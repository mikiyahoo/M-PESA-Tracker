import "server-only";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { desc, eq, gte } from "drizzle-orm";
import { DEMO_DOMAIN } from "@/auth";
import { getDb, schema, temporaryDb } from "@/db";
import type { CurrentUser } from "./access";
import { healthOf, NEEDS, type Daily, type DailyNumber, type Health, type Limits, type Need } from "./daily";
import { readDemoDaily } from "./demo-changes";
import { DONE, STATUS, STATUS_KEYS } from "./report";
import { addDays, today, ymd } from "./weeks";
import { fromSerial, readWorkbook, type Cell } from "./xlsx";

/**
 * The CEO's page. A team reports in the app (/daily) or on its sheet of the department workbook; the newer one counts.
 * The app only reads the workbook. It also says which teams there are and which numbers each one reports.
 */
const FILE = (process.env.DEPARTMENT_FILE ?? "").trim();
const SAMPLE = path.join(process.cwd(), "samples", "department-report.xlsx");
const NOT_TEAMS = new Set(["ceo page", "how to report", "list"]);

export type TopThing = { team: string; what: string; why: string; kind: Daily["top"][number]["kind"]; need: Need; due: string; days: number | null };
export type Measure = DailyNumber & { team: string; share: number | null; health: Health };
export type TeamRow = {
  team: string;
  goal: Measure | null;
  stuck: number;
  reported: boolean;
  date: string;
  projects: Daily["projects"];
  challenges: TopThing[];
};
export type Note = { team: string; what: string; details: string; type: string; date: string };
/** `sample` says which numbers are made up, or is empty. */
export type Today = { sample: string; date: string; top: TopThing[]; numbers: Measure[]; teams: TeamRow[]; notes: Note[]; problem: string };

/** A team's newest report. `by` is who sent it in the app, or empty for a sheet of the workbook. */
type Dept = { team: string; date: string; sample: boolean; by: string; content: Daily };
type Book = { depts: Dept[]; limits: Limits; lead: { name: string; team: string }[]; order: Map<string, number> };

/** A line of the workbook that asks for nothing is only news. */
export const isChallenge = (t: { kind?: string; need: Need }) => !!t.kind || t.need !== "Information";

const text = (c: Cell | undefined) => String(c ?? "").trim();
const num = (c: Cell | undefined) => (typeof c === "number" && Number.isFinite(c) ? c : null);
const day = (c: Cell | undefined) =>
  typeof c === "number" && c > 20000 && c < 80000 ? fromSerial(c) : /^\d{4}-\d{2}-\d{2}/.test(text(c)) ? text(c).slice(0, 10) : "";
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const between = (from: string, to: string) => Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 864e5));

/** Filled rows of a numbered section ("1. Top things…"): from two rows under its heading to the next heading. */
function section(rows: Cell[][], no: number) {
  const start = rows.findIndex((r) => text(r[0]).startsWith(no + ". "));
  if (start < 0) return [];
  const rest = rows.slice(start + 2);
  const end = rest.findIndex((r) => /^\d+\. /.test(text(r[0])));
  return (end < 0 ? rest : rest.slice(0, end)).filter((r) => text(r[1]));
}

function parseBook(sheets: { name: string; rows: Cell[][] }[]): Book {
  const how = sheets.find((s) => same(s.name, "How to report"))?.rows ?? [];
  const limit = (label: string, or: number) => num(how.find((r) => same(text(r[1]), label))?.[2]) ?? or;

  const depts = sheets
    .filter((s) => !NOT_TEAMS.has(s.name.toLowerCase()) && s.rows.some((r) => text(r[0]).startsWith("1. ")))
    .map(({ name, rows }): Dept => ({
      team: name,
      date: day(rows.find((r) => same(text(r[0]), "Date"))?.[2]),
      // A team removes the words "Sample data" from row 2 once its numbers are real
      sample: /sample data/i.test(text(rows[1]?.[0])),
      by: "",
      content: {
        top: section(rows, 1).map((r) => ({
          what: text(r[1]),
          why: text(r[2]),
          kind: "" as const,
          need: NEEDS.find((n) => same(n, text(r[3]))) ?? "Information",
          who: text(r[4]),
          due: day(r[5]),
          since: day(r[6]),
        })),
        numbers: section(rows, 2).map((r) => ({
          name: text(r[1]),
          meaning: text(r[2]),
          unit: text(r[3]),
          target: num(r[4]),
          now: num(r[5]),
          before: num(r[6]),
          better: same(text(r[9]), "Lower") ? "Lower" : "Higher",
        })),
        projects: section(rows, 3).map((r) => ({
          name: text(r[1]),
          next: text(r[2]),
          status: STATUS_KEYS.find((k) => same(STATUS[k][0], text(r[3]))) ?? "in_progress",
          who: text(r[4]),
          due: day(r[5]),
        })),
        notes: section(rows, 4).map((r) => ({ what: text(r[1]), details: text(r[2]), type: text(r[3]), who: text(r[4]), date: day(r[5]) })),
      },
    }));

  // Which numbers lead is chosen on the "CEO page" sheet
  const ceo = sheets.find((s) => same(s.name, "CEO page"))?.rows ?? [];
  const at = ceo.findIndex((r) => same(text(r[1]), "Number") && same(text(r[2]), "Team"));
  const lead: Book["lead"] = [];
  for (const r of at < 0 ? [] : ceo.slice(at + 1)) {
    if (!text(r[1])) break;
    lead.push({ name: text(r[1]), team: text(r[2]) });
  }
  const order = new Map(ceo.filter((r) => num(r[0]) !== null).map((r, i) => [text(r[1]).toLowerCase(), i]));
  return { depts, limits: { good: limit("On track", 1), fair: limit("At risk", 0.9) }, lead, order };
}

let last: { key: string; book: Book } | null = null;

async function loadBook(): Promise<{ book: Book; problem: string }> {
  const file = FILE || SAMPLE;
  try {
    const { mtimeMs, size } = await stat(file);
    const key = `${file}|${mtimeMs}|${size}`;
    if (last?.key !== key) last = { key, book: parseBook(await readWorkbook(await readFile(file))) };
    return {
      book: last.book,
      problem: last.book.depts.length ? "" : "No department sheets were found in the workbook. Each sheet needs the heading “1. Top things…” in column A.",
    };
  } catch (e) {
    console.error("Department workbook could not be read:", (e as Error).message);
    // Keep showing the last good version while Excel or OneDrive holds the file
    const problem = "The department workbook can't be read right now. Check that it is in its folder and closed, then reload.";
    return { book: last?.book ?? { depts: [], limits: { good: 1, fair: 0.9 }, lead: [], order: new Map() }, problem };
  }
}

/** Newest report sent in the app for each team, by the team's name in lower case. */
async function appReports(): Promise<Map<string, Dept>> {
  const out = new Map<string, Dept>();
  if (temporaryDb) {
    for (const r of await readDemoDaily()) out.set(r.team.toLowerCase(), { team: r.team, date: r.day, sample: true, by: r.by, content: r.content });
    return out;
  }
  const db = await getDb();
  const rows = await db
    .select({ r: schema.dailyReports, name: schema.users.name, email: schema.users.email })
    .from(schema.dailyReports)
    .innerJoin(schema.users, eq(schema.dailyReports.userId, schema.users.id))
    .where(gte(schema.dailyReports.day, ymd(addDays(new Date(), -60))))
    .orderBy(desc(schema.dailyReports.day));
  for (const { r, name, email } of rows)
    if (!out.has(r.team.toLowerCase()))
      out.set(r.team.toLowerCase(), {
        team: r.team,
        date: String(r.day).slice(0, 10),
        sample: email.endsWith(DEMO_DOMAIN),
        by: name || email,
        content: r.content,
      });
  return out;
}

async function loadDepts() {
  const [{ book, problem }, sent] = await Promise.all([loadBook(), appReports()]);
  const depts = book.depts.map((d) => {
    const own = sent.get(d.team.toLowerCase());
    // The built-in sample keeps one day for ever, so anything sent in the app is newer
    return own && (!FILE || own.date >= d.date) ? { ...own, team: d.team } : d;
  });
  return { book, depts, problem };
}

export async function loadToday(): Promise<Today> {
  const { book, depts, problem } = await loadDepts();
  const now = today();
  // The sample keeps its own day, so it doesn't look old
  const date = FILE
    ? now
    : (book.depts
        .map((d) => d.date)
        .sort()
        .at(-1) ?? now);
  const measures = depts.flatMap((d) => d.content.numbers.map((m): Measure => ({ ...m, team: d.team, ...healthOf(m, book.limits) })));
  const goal = (team: string) => measures.find((m) => m.team === team) ?? null;
  const picked = book.lead.flatMap((x) => measures.find((m) => same(m.team, x.team) && same(m.name, x.name)) ?? []);
  const madeUp = depts.filter((d) => d.sample).map((d) => d.team);

  const top = depts
    .flatMap((d) =>
      d.content.top.map((t): TopThing => ({
        team: d.team,
        what: t.what,
        why: t.why,
        kind: t.kind ?? "", // reports saved before this question have none
        need: t.need,
        due: t.due,
        days: t.since ? between(t.since, date) : null,
      })),
    )
    .sort((a, b) => NEEDS.indexOf(a.need) - NEEDS.indexOf(b.need) || (b.days ?? -1) - (a.days ?? -1));
  // Stuck projects first, finished ones last
  const rank = (p: Daily["projects"][number]) => (p.status === "blocked" || p.status === "missed" ? 0 : DONE.has(p.status) ? 2 : 1);

  return {
    sample: !madeUp.length ? "" : madeUp.length === depts.length ? "Sample data, all numbers are made up." : `Still sample data: ${madeUp.join(", ")}.`,
    date,
    top,
    numbers: picked.length ? picked : depts.flatMap((d) => goal(d.team) ?? []),
    teams: depts
      .map((d) => ({
        team: d.team,
        goal: goal(d.team),
        stuck: d.content.projects.filter((p) => p.status === "blocked" || p.status === "missed").length,
        reported: d.date === (d.by ? now : date),
        date: d.date,
        projects: [...d.content.projects].sort((a, b) => rank(a) - rank(b)),
        challenges: top.filter((t) => t.team === d.team && isChallenge(t)),
      }))
      .sort((a, b) => (book.order.get(a.team.toLowerCase()) ?? 99) - (book.order.get(b.team.toLowerCase()) ?? 99)),
    notes: depts
      .flatMap((d) => d.content.notes.map((n): Note => ({ team: d.team, what: n.what, details: n.details, type: n.type, date: n.date })))
      .sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999")),
    problem,
  };
}

const isDemo = (u: CurrentUser) => u.email.endsWith(DEMO_DOMAIN);

/** Admins report for any team; a manager only for the team named like their department. */
function dailyTeams(user: CurrentUser, teams: string[]) {
  if (user.role === "admin") return teams;
  if (user.role !== "manager") return [];
  const own = teams.filter((t) => same(t, user.department));
  // The demo manager's department has no daily report, so they try it with the sample's Product team
  return own.length || !isDemo(user) ? own : teams.filter((t) => same(t, "Product"));
}

/** What the form starts with: today's report if it was sent, or else what is still open from the last one. */
function startFrom(d: Dept, user: CurrentUser, now: string): Daily {
  if (d.date === now && (d.by || !d.sample)) return d.content;
  const { top, numbers, projects, notes } = d.content;
  // Made-up targets and topics must not slip into a real report
  if (d.sample && !isDemo(user)) return { top: [], numbers: numbers.map((m) => ({ ...m, target: null, now: null, before: null })), projects: [], notes: [] };
  return {
    top: top.filter(isChallenge).map((t) => ({ ...t, since: t.since || d.date })),
    numbers: numbers.map((m) => ({ ...m, now: null, before: m.now ?? m.before })),
    projects: projects.filter((p) => !DONE.has(p.status)),
    notes: notes.filter((n) => n.date >= now),
  };
}

export type DailyStart = { team: string; day: string; start: Daily; limits: Limits; sentBy: string };
export type DailyTeams = { teams: { team: string; reported: boolean }[]; chosen: DailyStart | null; problem: string };

export async function loadDaily(user: CurrentUser, wanted = ""): Promise<DailyTeams> {
  const { book, depts, problem } = await loadDepts();
  const now = today();
  const names = dailyTeams(
    user,
    depts.map((d) => d.team),
  );
  const mine = depts.filter((d) => names.includes(d.team));
  const d = mine.find((x) => same(x.team, wanted)) ?? (mine.length === 1 ? mine[0] : undefined);
  return {
    teams: mine.map((x) => ({ team: x.team, reported: x.date === now && (!!x.by || !x.sample) })),
    chosen: d ? { team: d.team, day: now, start: startFrom(d, user, now), limits: book.limits, sentBy: d.date === now ? d.by : "" } : null,
    problem:
      problem ||
      (depts.length && !mine.length ? "Your department has no daily report yet. Ask the PMO to give it the same name as its sheet in the workbook." : ""),
  };
}
