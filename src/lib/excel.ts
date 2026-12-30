import "server-only";
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { basename, dirname, extname } from "node:path";
import { DEMO_DOMAIN } from "@/auth";
import { getDb, schema, temporaryDb } from "@/db";
import { normalizeWeek, STATUS, type WeekContent } from "./report";
import { addDays, lastWeek, monday, parseDate, weekLabel, ymd } from "./weeks";
import { readWorkbook, toSerial, writeWorkbook, type Cell, type Sheet } from "./xlsx";

/**
 * Writes every report to an Excel file (normally inside a synced OneDrive folder):
 * one sheet per team, weeks below each other. People only read it. Reading changes back made
 * OneDrive conflicts whenever someone edited online while the app saved.
 */
const FILE = temporaryDb ? "" : (process.env.EXCEL_FILE ?? "").trim();
const SAMPLE_ONLY = process.env.EXCEL_SAMPLE_ONLY === "true";
/** One file a year: weeks before this Monday stay in the older file and in the database. */
const SINCE = (process.env.EXCEL_SINCE ?? "").trim();
const STATE = ".data/excel-written.json";

const HOW = "How it works";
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
type Block = { team: string; week: string; userId: string; lines: Line[]; savedAt: Date };
/** What the app wrote last, to leave the file alone when nothing changed. */
type State = { file: string; mtime: number; size: number; content: string };

type Shared = { busy?: Promise<void>; problem: string };
const g = globalThis as unknown as { __wrtExcel?: Shared };
const shared: Shared = (g.__wrtExcel ??= { problem: "" });

const text = (c: Cell | undefined) =>
  String(c ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+$/gm, "")
    .replace(/\n+$/, "");
const word = (c: Cell | undefined) => text(c).trim();
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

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
  return { blocks, labels, people, teams: [...names.values()] };
}
type Db = Awaited<ReturnType<typeof loadDb>>;

const isoWeek = (d: Date) => {
  const thursday = addDays(d, 3);
  return 1 + Math.floor((Date.UTC(thursday.getFullYear(), thursday.getMonth(), thursday.getDate()) - Date.UTC(thursday.getFullYear(), 0, 1)) / (7 * 864e5));
};

function buildSheets(db: Db): Sheet[] {
  const weeks = [...new Set([...db.blocks.map((b) => b.week), lastWeek(), ymd(monday(new Date()))])].filter((w) => w >= SINCE).sort();
  const lines: [string, "title" | "section" | "note"][] = [
    ["M-PESA weekly reports", "title"],
    [SAMPLE_ONLY ? "Test file with a made-up team." : "Written by the weekly report tracker.", "note"],
    ["", "note"],
    ["How it is arranged", "section"],
    ["Each team has its own sheet. The oldest week is at the top and each new week is added below it.", "note"],
    ["Each line is one project, priority or request from one person. A red bar shows where a week starts.", "note"],
    ["", "note"],
    ["Only for reading", "section"],
    ["The app writes this file each time a report is saved. To change something, use the app: what is typed here is replaced.", "note"],
    ["Personal notes are not stored here.", "note"],
    ["", "note"],
    ["Who can see it", "section"],
    ["Anyone who can open this file sees every team.", "note"],
  ];
  const header = (cols: [string, number][]) => ({ cells: cols.map(([v]) => ({ v, s: "head" as const })), height: 32 });
  const peopleCols: [string, number][] = [
    ["Name", 28],
    ["Work email", 34],
    ["Job title", 24],
    ["Team (same as the sheet name)", 32],
    ["View", 12],
  ];
  return [
    { name: HOW, widths: [3, 120], rows: lines.map(([v, s]) => ({ cells: [null, { v, s }], height: s === "title" ? 28 : v.length > 125 ? 30 : 16 })) },
    {
      name: PEOPLE,
      widths: peopleCols.map((c) => c[1]),
      header: true,
      rows: [header(peopleCols), ...db.people.map((p) => ({ cells: p.map((v) => ({ v })) }))],
    },
    ...db.teams.map((team): Sheet => {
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
            const at = b.savedAt;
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
        rows.push({ cells: [] });
      }
      return {
        name: team,
        tab: true,
        header: true,
        widths: COLUMNS.map((c) => c[1]),
        rows,
        marks: [
          { col: "D", texts: [STATUS.live[0], STATUS.completed[0], STATUS.delivered[0]], look: 0 },
          { col: "D", texts: [STATUS.missed[0], STATUS.blocked[0]], look: 1 },
          { col: "D", texts: [STATUS.testing[0]], look: 2 },
          { col: "D", texts: [STATUS.in_review[0]], look: 3 },
          { col: "E", texts: ["Yes"], look: 1 },
        ],
      };
    }),
  ];
}

const fileInfo = () =>
  stat(FILE).then(
    (s) => ({ mtime: s.mtimeMs, size: s.size }),
    (e: NodeJS.ErrnoException) => {
      if (e.code === "ENOENT") return null;
      throw e;
    },
  );

/** The values only: OneDrive and Excel rewrite the file in their own way without changing what it says. */
const valuesOf = (sheets: { name: string; rows: Cell[][] }[]) =>
  JSON.stringify(
    sheets.map((s) => [s.name, s.rows.flatMap((r, i) => r.map((c, j) => [i, j, typeof c === "number" ? c.toFixed(4) : text(c)]).filter((c) => c[2] !== ""))]),
  );

async function run() {
  const sheets = buildSheets(await loadDb());
  const content = createHash("sha1").update(JSON.stringify(sheets)).digest("base64url");
  const state: State | null = await readFile(STATE, "utf8").then(JSON.parse, () => null);
  const info = await fileInfo();
  if (info && state?.file === FILE && state.content === content) {
    if (state.mtime === info.mtime && state.size === info.size) return;
    const now = await readWorkbook(await readFile(FILE)).then(valuesOf, () => "");
    if (now === valuesOf(sheets.map((s) => ({ name: s.name, rows: s.rows.map((r) => r.cells.map((c) => c?.v ?? null)) })))) return remember(content);
  }
  // Someone else's version (or an older one) is kept before it is replaced
  if (info?.size && !(state?.file === FILE && state.mtime === info.mtime && state.size === info.size))
    await writeFile(".data/excel-before.xlsx", await readFile(FILE));
  await writeFile(FILE, await writeWorkbook(sheets)); // in place, so OneDrive keeps the same file and link
  await remember(content);
}

const remember = async (content: string) => writeFile(STATE, JSON.stringify({ file: FILE, ...(await fileInfo())!, content } satisfies State));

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
      if (["EBUSY", "EPERM", "EACCES"].includes(code))
        shared.problem =
          "The file is open in Excel on this computer, so the app can't save to it yet. Close it there; the app keeps the changes and tries again.";
      else if (code === "ENOSPC") shared.problem = "The drive is full, so the app can't save to the Excel file. Free some space, then reload.";
      else if (code === "ENOENT") shared.problem = "The folder for the Excel file doesn't exist. Check EXCEL_FILE.";
      else {
        console.error("Excel sync failed:", e);
        shared.problem = "The Excel file couldn't be saved. Reports are still safe in the app.";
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
    sampleOnly: SAMPLE_ONLY,
    copies,
    changed: info ? new Date(info.mtime) : null,
  };
}
