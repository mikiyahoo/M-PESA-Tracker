import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { appendFile, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { basename, dirname, extname } from "node:path";
import { and, eq } from "drizzle-orm";
import { DEMO_DOMAIN } from "@/auth";
import { getDb, schema, temporaryDb } from "@/db";
import { cleanWeek, normalizeWeek, STATUS, STATUS_KEYS, type WeekContent } from "./report";
import { audit } from "./users";
import { addDays, lastWeek, monday, parseDate, weekLabel, ymd } from "./weeks";
import { fromSerial, readWorkbook, toSerial, writeWorkbook, type Cell, type Sheet } from "./xlsx";

/**
 * Keeps an Excel file (normally inside a synced OneDrive folder) and the database the same:
 * one sheet per team, weeks below each other. The database is the working copy, so the app
 * still works while the file is locked, and things Excel has no column for are not lost.
 */
const FILE = temporaryDb ? "" : (process.env.EXCEL_FILE ?? "").trim();
const SAMPLE_ONLY = process.env.EXCEL_SAMPLE_ONLY === "true";
/** One file a year: weeks before this Monday stay in the older file and in the database. */
const SINCE = (process.env.EXCEL_SINCE ?? "").trim();
const STATE = ".data/excel.json";

const HOW = "How it works";
const MARK = "Version mark, used by the app: ";
const PEOPLE = "People";
const TYPES = { update: "Update", plan: "Next week", support: "Support", risk: "Risk", blocker: "Blocker" } as const;
const COLUMNS: [string, number][] = [
  ["Person", 20],
  ["Type", 12],
  ["Project or topic", 28],
  ["Status", 21],
  ["High priority", 10],
  ["Details (first line is the summary, one point per line below)", 62],
  ["Target or due date", 14],
  ["Test results", 24],
  ["Saved at", 17],
  ["Week start", 12],
];

/** One line of a team sheet, as text. */
type Line = { type: string; project: string; status: string; high: boolean; details: string; date: string; tests: string };
type Block = { team: string; week: string; userId: string; lines: Line[]; savedAt?: Date };
/** A line we can't place. It is written back as it was, never dropped. */
type Unknown = { sheet: string; week: string; cells: Cell[] };
type Seen = Record<string, string>;
/**
 * What the file held after the last sync, to tell a change made in Excel from one made in the app.
 * `saves` does the same for earlier saves: after a OneDrive conflict an older version can come back,
 * and its old lines must not be taken for new edits.
 */
type State = {
  file: string;
  mtime: number;
  size: number;
  seen: Seen;
  saves?: { id: string; seen: Seen }[];
  labels: Record<string, string>;
  view: string;
  weeks: string[];
};

type Shared = { busy?: Promise<void>; problem: string; unknown: string[] };
const g = globalThis as unknown as { __wrtExcel?: Shared };
const shared: Shared = (g.__wrtExcel ??= { problem: "", unknown: [] });

const hash = (x: unknown) => createHash("sha1").update(JSON.stringify(x)).digest("base64url");
const text = (c: Cell | undefined) =>
  String(c ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+$/gm, "")
    .replace(/\n+$/, "");
const word = (c: Cell | undefined) => text(c).trim();
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const key = (userId: string, week: string) => userId + "|" + week;

class Problem extends Error {}

function toLines(w: WeekContent): Line[] {
  const line = (x: Partial<Line>): Line => ({
    type: x.type!,
    project: word(x.project),
    status: x.status ?? "",
    high: !!x.high,
    details: text(x.details),
    date: x.date ?? "",
    tests: text(x.tests),
  });
  return [
    ...w.accomplishments.map((a) =>
      line({
        type: TYPES.update,
        project: a.project,
        status: STATUS[a.status][0],
        high: a.high,
        details: [a.summary, ...a.items].join("\n"),
        date: a.targetDate,
        tests: a.metrics.map((m) => `${m.label}: ${m.value}`).join("\n"),
      }),
    ),
    ...w.plan.map((p) => line({ type: TYPES.plan, project: p.project, high: p.high, details: p.items.join("\n"), date: p.due })),
    ...w.challenges.map((c) => line({ type: TYPES[c.kind], project: c.title, details: c.detail })),
  ];
}

/** `old` supplies what Excel has no column for. */
function fromLines(lines: Line[], old?: WeekContent): WeekContent {
  const parts = (s: string) =>
    s
      .split("\n")
      .map((x) => x.trim())
      .filter(Boolean);
  const of = (t: string) => lines.filter((l) => l.type === t);
  return cleanWeek(
    normalizeWeek({
      weekNo: old?.weekNo,
      personal: old?.personal,
      accomplishments: of(TYPES.update).map((l) => {
        const [summary, ...items] = l.details.split("\n").map((x) => x.trim());
        return {
          project: l.project,
          summary,
          items: items.filter(Boolean),
          status: STATUS_KEYS.find((k) => STATUS[k][0] === l.status),
          high: l.high,
          targetDate: l.date,
          previousTarget: old?.accomplishments.find((a) => same(a.project.trim(), l.project))?.previousTarget,
          metrics: parts(l.tests).map((t) => {
            const at = t.indexOf(":");
            return at < 0 ? { label: t, value: "" } : { label: t.slice(0, at).trim(), value: t.slice(at + 1).trim() };
          }),
        };
      }),
      plan: of(TYPES.plan).map((l) => ({ project: l.project, items: parts(l.details), due: l.date, high: l.high })),
      challenges: (["support", "risk", "blocker"] as const).flatMap((kind) => of(TYPES[kind]).map((l) => ({ title: l.project, detail: l.details, kind }))),
    }),
  );
}

function readLine(cells: Cell[]): Line | null {
  const type = word(cells[1]) ? Object.values(TYPES).find((t) => same(t, word(cells[1]))) : TYPES.update;
  const project = word(cells[2]);
  let details = text(cells[5]);
  if (!type || (!project && !details.trim())) return null;
  let date = "";
  const d = cells[6];
  if (typeof d === "number") date = fromSerial(d);
  else if (word(d)) {
    const t = word(d);
    const parsed = /\d{4}/.test(t) ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(t) ? t + "T00:00" : t) : null;
    if (parsed && !isNaN(+parsed)) date = ymd(parsed);
    else details += `\nTarget: ${t}`; // "end of January" is not a date, but it must not disappear
  }
  const update = type === TYPES.update;
  const status = STATUS_KEYS.map((k) => STATUS[k][0]).find((s) => same(s, word(cells[3])));
  return {
    type,
    project,
    status: update ? (status ?? STATUS.in_progress[0]) : "",
    high: /^(yes|y|x|true|high|1)$/i.test(word(cells[4])),
    details,
    date,
    tests: update ? text(cells[7]) : "",
  };
}

/** Sheet names can't be long or hold some signs, and must differ. */
function sheetNames(teams: string[]) {
  const used = new Set([HOW, PEOPLE].map((x) => x.toLowerCase()));
  return new Map(
    [...teams].sort().map((t) => {
      const base =
        t
          .replace(/[[\]:*?/\\]/g, "-")
          .replace(/^'+|'+$/g, "")
          .slice(0, 28)
          .trim() || "Team";
      let name = base;
      for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base} ${i}`;
      used.add(name.toLowerCase());
      return [t, name];
    }),
  );
}

async function loadDb() {
  const db = await getDb();
  const depts = new Map((await db.select().from(schema.departments)).map((d) => [d.id, d.name]));
  const users = (await db.select().from(schema.users))
    .filter((u) => !SAMPLE_ONLY || u.email.endsWith(DEMO_DOMAIN))
    .sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email) || a.email.localeCompare(b.email));
  const reports = (await db.select().from(schema.reports)).map((r) => ({ ...r, week: String(r.week).slice(0, 10), content: normalizeWeek(r.content) }));

  const shown = (u: (typeof users)[number]) => (u.name || u.email).trim();
  const labels = new Map(users.map((u) => [u.id, users.some((x) => x !== u && same(shown(x), shown(u))) ? `${shown(u)} (${u.email})` : shown(u)]));
  const team = (u: (typeof users)[number]) => (u.departmentId && depts.get(u.departmentId)) || "No department";
  const reporting = new Set(reports.map((r) => r.userId));
  const names = sheetNames([...new Set(users.filter((u) => u.departmentId || reporting.has(u.id)).map(team))]);

  const blocks: Block[] = users.flatMap((u) =>
    reports
      .filter((r) => r.userId === u.id && r.week >= SINCE)
      .map((r) => ({ team: names.get(team(u))!, week: r.week, userId: u.id, lines: toLines(r.content), savedAt: new Date(r.submittedAt) }))
      .filter((b) => b.lines.length),
  );
  const people: string[][] = users.map((u) => [labels.get(u.id)!, u.email, u.jobTitle, names.get(team(u)) ?? "", u.role[0].toUpperCase() + u.role.slice(1)]);
  return { reports, blocks, labels, people, teams: [...names.values()] };
}
type Db = Awaited<ReturnType<typeof loadDb>>;

function parse(sheets: { name: string; rows: Cell[][] }[], who: (label: string) => string | undefined) {
  const blocks = new Map<string, Block>();
  const unknown: Unknown[] = [];
  const weeks = new Set<string>();
  const others: { name: string; rows: Cell[][] }[] = [];
  let people: string[][] = [];
  let mark = "";
  for (const s of sheets) {
    if (s.name === HOW) {
      mark =
        s.rows
          .map((r) => word(r[1]))
          .find((t) => t.startsWith(MARK.trim()))
          ?.slice(MARK.length)
          .trim() ?? "";
      continue;
    }
    if (s.name === PEOPLE) {
      people = s.rows
        .slice(1)
        .filter((r) => r.some((c) => word(c)))
        .map((r) => Array.from({ length: 5 }, (_, i) => word(r[i])));
      continue;
    }
    if (!(same(word(s.rows[0]?.[0]), "Person") && same(word(s.rows[0]?.[1]), "Type"))) {
      if (s.rows.some((r) => r.some((c) => word(c)))) others.push(s);
      continue;
    }
    let week = "";
    s.rows.slice(1).forEach((cells, i) => {
      if (!cells.some((c) => word(c))) return;
      const where = `Sheet "${s.name}", row ${i + 2}`;
      if (/^week\s*\d+$/i.test(word(cells[0])) && !word(cells[1])) {
        const start = typeof cells[9] === "number" ? fromSerial(cells[9]) : word(cells[9]);
        const d = parseDate(start);
        if (!d) throw new Problem(`${where}: the red week bar has no date in the column "Week start". Add the Monday's date, then reload.`);
        const next = ymd(monday(d));
        if (next <= week) throw new Problem(`${where}: the weeks are out of order. Undo the last change in Excel, then reload.`);
        week = next;
        weeks.add(week);
        return;
      }
      if (!week) throw new Problem(`${where}: this line is above the first red week bar. Move it below a week, then reload.`);
      const userId = who(word(cells[0]));
      const line = readLine(cells);
      if (!userId || !line) return void unknown.push({ sheet: s.name, week, cells });
      const b = blocks.get(key(userId, week)) ?? { team: s.name, week, userId, lines: [] };
      b.lines.push(line);
      blocks.set(key(userId, week), b);
    });
  }
  return { blocks: [...blocks.values()], unknown, weeks: [...weeks], others, people, mark };
}

/** The order of people inside a week doesn't matter; everything else does. */
const viewOf = (blocks: Block[], labels: Map<string, string>, people: string[][]) =>
  hash([blocks.map((b) => [b.team, b.week, labels.get(b.userId), hash(b.lines)].join("|")).sort(), people]);

const isoWeek = (d: Date) => {
  const thursday = addDays(d, 3);
  return 1 + Math.floor((Date.UTC(thursday.getFullYear(), thursday.getMonth(), thursday.getDate()) - Date.UTC(thursday.getFullYear(), 0, 1)) / (7 * 864e5));
};

function buildSheets(db: Db, unknown: Unknown[], others: { name: string; rows: Cell[][] }[], weeks: string[], mark: string): Sheet[] {
  const lines: [string, "title" | "section" | "note"][] = [
    ["M-PESA weekly reports", "title"],
    [SAMPLE_ONLY ? "Test file with a made-up team." : "Written by the weekly report tracker.", "note"],
    ["", "note"],
    ["How it is arranged", "section"],
    ["Each team has its own sheet. The oldest week is at the top and each new week is added below it.", "note"],
    ["Each line is one project, priority or request from one person. A red bar shows where a week starts.", "note"],
    ["", "note"],
    ["What you can change here", "section"],
    ["Type, Project, Status, High priority, Details, Target date and Test results. Choose Type and Status from the list in the cell.", "note"],
    ["To add a line, insert a row under the right week and write the name exactly as on the People sheet.", "note"],
    ["Example: Demo Employee | Update | Bill payment redesign | In review | Yes | Screens sent for review. | 22 Jan 2027", "note"],
    ["", "note"],
    ["What to leave alone", "section"],
    ["Sheet names, the column titles in row 1, the red week bars, and the columns Saved at and Week start. The app uses them to find its place.", "note"],
    ["To delete a person's whole week, use the app. If you delete it here, the app puts it back.", "note"],
    ["Change names, teams and views in the app. The People sheet is only a list.", "note"],
    ["The app writes its own formatting again when it saves, so extra colours and notes on cells are not kept.", "note"],
    ["", "note"],
    ["Who can see it", "section"],
    ["Anyone who can open this file sees every team. Personal notes are not stored here.", "note"],
    ["", "note"],
    [MARK + mark, "note"],
  ];
  const header = (cols: [string, number][]) => ({ cells: cols.map(([v]) => ({ v, s: "head" as const })), height: 32 });
  const peopleCols: [string, number][] = [
    ["Name", 28],
    ["Work email", 34],
    ["Job title", 24],
    ["Team (same as the sheet name)", 32],
    ["View", 12],
  ];
  const teams = [...new Set([...db.teams, ...unknown.map((u) => u.sheet)])];
  return [
    { name: HOW, widths: [3, 120], rows: lines.map(([v, s]) => ({ cells: [null, { v, s }], height: s === "title" ? 28 : v.length > 125 ? 30 : 16 })) },
    {
      name: PEOPLE,
      widths: peopleCols.map((c) => c[1]),
      header: true,
      rows: [header(peopleCols), ...db.people.map((p) => ({ cells: p.map((v) => ({ v })) }))],
    },
    ...teams.map((team): Sheet => {
      const rows: Sheet["rows"] = [header(COLUMNS)];
      for (const week of weeks) {
        const start = parseDate(week)!;
        rows.push({
          height: 24,
          cells: COLUMNS.map((_, i) =>
            i === 0
              ? { v: `Week ${isoWeek(start)}`, s: "week" }
              : i === 2
                ? { v: weekLabel(week), s: "week" }
                : i === 9
                  ? { v: toSerial(week), s: "weekDate" }
                  : { v: null, s: "week" },
          ),
        });
        for (const b of db.blocks.filter((x) => x.team === team && x.week === week))
          for (const l of b.lines) {
            const tall = Math.max(
              l.details.split("\n").reduce((n, x) => n + Math.max(1, Math.ceil(x.length / 62)), 0),
              l.tests.split("\n").length,
              Math.ceil(l.project.length / 26),
            );
            const at = b.savedAt!;
            rows.push({
              height: Math.min(400, Math.max(18, 13.5 * tall + 5)),
              cells: [
                { v: db.labels.get(b.userId)!, s: "text" },
                { v: l.type, s: "text" },
                { v: l.project, s: "wrap" },
                { v: l.status, s: "text" },
                { v: l.high ? "Yes" : "", s: "text" },
                { v: l.details, s: "wrap" },
                { v: l.date ? toSerial(l.date) : null, s: "date" },
                { v: l.tests, s: "wrap" },
                { v: toSerial(ymd(at)) + (at.getHours() * 60 + at.getMinutes()) / 1440, s: "greyTime" },
                { v: toSerial(week), s: "greyDate" },
              ],
            });
          }
        for (const u of unknown.filter((x) => x.sheet === team && x.week === week))
          rows.push({ cells: COLUMNS.map((_, i) => ({ v: u.cells[i] ?? null, s: i === 6 ? "date" : i === 8 ? "greyTime" : i === 9 ? "greyDate" : "wrap" })) });
        rows.push({ cells: [] });
      }
      return {
        name: team,
        tab: true,
        header: true,
        widths: COLUMNS.map((c) => c[1]),
        rows,
        lists: { B: Object.values(TYPES), D: STATUS_KEYS.map((k) => STATUS[k][0]), E: ["Yes"] },
        marks: [
          { col: "D", texts: [STATUS.live[0], STATUS.completed[0], STATUS.delivered[0]], look: 0 },
          { col: "D", texts: [STATUS.missed[0], STATUS.blocked[0]], look: 1 },
          { col: "D", texts: [STATUS.testing[0]], look: 2 },
          { col: "D", texts: [STATUS.in_review[0]], look: 3 },
          { col: "E", texts: ["Yes"], look: 1 },
        ],
      };
    }),
    // Someone's own extra sheets: the values are kept
    ...others.map((o): Sheet => ({
      name: o.name,
      widths: Array(Math.max(1, ...o.rows.map((r) => r.length))).fill(18),
      rows: o.rows.map((r) => ({ cells: r.map((v) => ({ v })) })),
    })),
  ];
}

/** Brings changes made in Excel into the database. Returns how many weeks changed. */
async function importChanges(blocks: Block[], known: Db, seen: Seen) {
  const db = await getDb();
  let changed = 0;
  for (const b of blocks) {
    const k = key(b.userId, b.week);
    const h = hash(b.lines);
    const old = known.reports.find((r) => r.userId === b.userId && r.week === b.week);
    if (h === seen[k] || (old && h === hash(toLines(old.content)))) continue;
    const content = fromLines(b.lines, old?.content);
    if (old) {
      await appendFile(".data/excel-replaced.jsonl", JSON.stringify({ at: new Date(), userId: b.userId, week: b.week, content: old.content }) + "\n");
      await db
        .update(schema.reports)
        .set({ content, submittedAt: new Date() })
        .where(and(eq(schema.reports.userId, b.userId), eq(schema.reports.week, b.week)));
    } else await db.insert(schema.reports).values({ id: randomUUID(), userId: b.userId, week: b.week, content, source: "Excel" }).onConflictDoNothing();
    await audit(null, "excel", `${b.userId}/${b.week}`);
    changed++;
  }
  return changed;
}

const fileInfo = () =>
  stat(FILE).then(
    (s) => ({ mtime: s.mtimeMs, size: s.size }),
    (e: NodeJS.ErrnoException) => {
      if (e.code === "ENOENT") return null;
      throw e;
    },
  );

async function run() {
  const state: State | null = await readFile(STATE, "utf8").then(
    (t) => (JSON.parse(t).file === FILE ? JSON.parse(t) : null),
    () => null,
  );
  const info = await fileInfo();
  if (!info && state) throw new Problem("The Excel file is no longer in its folder. Put it back, or check that OneDrive is running.");
  const untouched = !!info && info.mtime === state?.mtime && info.size === state.size;

  let db = await loadDb();
  const wanted = () => [...new Set([...db.blocks.map((b) => b.week), lastWeek(), ymd(monday(new Date()))])].filter((w) => w >= SINCE).sort();
  if (untouched && state!.view === viewOf(db.blocks, db.labels, db.people) && wanted().every((w) => state!.weeks.includes(w))) return;

  const before = info ? await readFile(FILE) : null;
  const byLabel = new Map([...Object.entries(state?.labels ?? {}), ...[...db.labels].map(([id, l]) => [l.toLowerCase(), id] as const)]);
  const ids = new Set(db.labels.keys());
  const file = parse(before?.length ? await readWorkbook(before) : [], (l) => {
    const id = byLabel.get(l.toLowerCase());
    return id && ids.has(id) ? id : undefined;
  });
  shared.unknown = file.unknown.map((u) => `${u.sheet}, ${word(u.cells[0]) || "no name"}, ${word(u.cells[2]) || "no project"}`);
  if (!untouched && (await importChanges(file.blocks, db, state?.saves?.find((x) => x.id === file.mark)?.seen ?? state?.seen ?? {}))) db = await loadDb();

  const view = viewOf(db.blocks, db.labels, db.people);
  const weeks = [...new Set([...file.weeks, ...wanted()])].sort();
  let now = info;
  let mark = file.mark;
  // Leave the file alone when it already says the same: someone may have it open.
  if (!before || view !== viewOf(file.blocks, db.labels, file.people) || weeks.some((w) => !file.weeks.includes(w))) {
    mark = randomUUID().slice(0, 8);
    const out = await writeWorkbook(buildSheets(db, file.unknown, file.others, weeks, mark));
    const latest = await fileInfo();
    if (latest?.mtime !== info?.mtime) return run(); // saved by someone else in the meantime: read it first
    if (before?.length) await writeFile(".data/excel-before.xlsx", before);
    await writeFile(FILE, out); // in place, so OneDrive keeps the same file and link
    now = await fileInfo();
  }
  const seen = Object.fromEntries(db.blocks.map((b) => [key(b.userId, b.week), hash(b.lines)]));
  const next: State = {
    file: FILE,
    ...now!,
    seen,
    saves: [{ id: mark, seen }, ...(state?.saves ?? []).filter((x) => x.id !== mark)].slice(0, 20),
    labels: Object.fromEntries([...db.labels].map(([id, l]) => [l.toLowerCase(), id])),
    view,
    weeks,
  };
  await writeFile(STATE, JSON.stringify(next));
}

/** Safe to call often. Never fails the page: a problem is shown to admins and tried again next time. */
export async function syncExcel() {
  if (!FILE) return;
  const turn = (shared.busy ?? Promise.resolve()).then(async () => {
    try {
      await mkdir(".data", { recursive: true });
      await run();
      shared.problem = "";
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code ?? "";
      if (e instanceof Problem) shared.problem = e.message;
      else if (["EBUSY", "EPERM", "EACCES"].includes(code))
        shared.problem =
          "The file is open in Excel on this computer, so the app can't save to it yet. Close it there; the app keeps the changes and tries again.";
      else if (code === "ENOSPC") shared.problem = "The drive is full, so the app can't save to the Excel file. Free some space, then reload.";
      else if (code === "ENOENT") shared.problem = "The folder for the Excel file doesn't exist. Check EXCEL_FILE.";
      else {
        console.error("Excel sync failed:", e);
        shared.problem = "The Excel file couldn't be read or saved. Reports are still safe in the app.";
      }
    }
  });
  shared.busy = turn;
  await turn;
}

/** For the Admin page. */
export async function excelStatus() {
  if (!FILE) return null;
  // When the file changed online and here before a sync, OneDrive keeps both: "Reports.xlsx" and "Reports-COMPUTER.xlsx"
  const own = basename(FILE, extname(FILE)).toLowerCase() + "-";
  const names = await readdir(dirname(FILE)).catch(() => []);
  const copies = names.filter((n) => n.toLowerCase().startsWith(own) && extname(n).toLowerCase() === extname(FILE).toLowerCase());
  const info = await fileInfo().catch(() => null);
  return {
    file: basename(FILE),
    problem: shared.problem,
    unknown: shared.unknown,
    sampleOnly: SAMPLE_ONLY,
    copies,
    changed: info ? new Date(info.mtime) : null,
  };
}
