import "server-only";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { today } from "./weeks";
import { fromSerial, readWorkbook, type Cell } from "./xlsx";

/** The CEO's page. It only reads the department workbook; the teams fill that in themselves. */
const FILE = (process.env.DEPARTMENT_FILE ?? "").trim();
const SAMPLE = path.join(process.cwd(), "samples", "department-report.xlsx");
const NOT_TEAMS = new Set(["ceo page", "how to report", "list"]);

export type Need = "Decision" | "Help" | "Information";
export type TopThing = { team: string; what: string; why: string; need: Need; who: string; due: string; days: number | null };
export type Health = "On track" | "At risk" | "Off track" | "";
export type Measure = {
  name: string;
  team: string;
  unit: string;
  target: number | null;
  now: number | null;
  before: number | null;
  share: number | null;
  health: Health;
};
export type TeamRow = { team: string; goal: Measure | null; stuck: number; reported: boolean; date: string };
export type Note = { team: string; what: string; details: string; type: string; who: string; date: string };
/** `sample` says which numbers are made up, or is empty. */
export type Today = { sample: string; date: string; top: TopThing[]; numbers: Measure[]; teams: TeamRow[]; notes: Note[]; problem: string };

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

export function parseDepartments(sheets: { name: string; rows: Cell[][] }[], sample: boolean, now: string): Today {
  const how = sheets.find((s) => same(s.name, "How to report"))?.rows ?? [];
  const limit = (label: string, or: number) => num(how.find((r) => same(text(r[1]), label))?.[2]) ?? or;
  const good = limit("On track", 1);
  const fair = limit("At risk", 0.9);

  const measure = (team: string, r: Cell[]): Measure => {
    const target = num(r[4]);
    const value = num(r[5]);
    const lower = same(text(r[9]), "Lower");
    const share = target === null || value === null ? null : lower ? (value === 0 ? 1 : target / value) : target === 0 ? null : value / target;
    const health: Health = share === null ? "" : share >= good ? "On track" : share >= fair ? "At risk" : "Off track";
    return { name: text(r[1]), team, unit: text(r[3]), target, now: value, before: num(r[6]), share, health };
  };

  const depts = sheets
    .filter((s) => !NOT_TEAMS.has(s.name.toLowerCase()) && s.rows.some((r) => text(r[0]).startsWith("1. ")))
    .map((s) => ({
      team: s.name,
      rows: s.rows,
      date: day(s.rows.find((r) => same(text(r[0]), "Date"))?.[2]),
      measures: section(s.rows, 2).map((r) => measure(s.name, r)),
    }));
  // A team removes the words "Sample data" from row 2 once its numbers are real
  const madeUp = depts.filter((d) => /sample data/i.test(text(d.rows[1]?.[0]))).map((d) => d.team);
  // The sample keeps its own day, so it doesn't look old
  const date = sample
    ? (depts
        .map((d) => d.date)
        .sort()
        .at(-1) ?? now)
    : now;

  const rank: Record<Need, number> = { Decision: 0, Help: 1, Information: 2 };
  const top = depts
    .flatMap((d) =>
      section(d.rows, 1).map((r): TopThing => {
        const need = (Object.keys(rank) as Need[]).find((n) => same(n, text(r[3]))) ?? "Information";
        const since = day(r[6]);
        return { team: d.team, what: text(r[1]), why: text(r[2]), need, who: text(r[4]), due: day(r[5]), days: since ? between(since, date) : null };
      }),
    )
    .sort((a, b) => rank[a.need] - rank[b.need] || (b.days ?? -1) - (a.days ?? -1));

  // Which numbers lead is chosen on the "CEO page" sheet; without it, every team's main goal is shown
  const ceo = sheets.find((s) => same(s.name, "CEO page"))?.rows ?? [];
  const at = ceo.findIndex((r) => same(text(r[1]), "Number") && same(text(r[2]), "Team"));
  const picked: Measure[] = [];
  for (const r of at < 0 ? [] : ceo.slice(at + 1)) {
    if (!text(r[1])) break;
    const m = depts.find((d) => same(d.team, text(r[2])))?.measures.find((x) => same(x.name, text(r[1])));
    if (m) picked.push(m);
  }
  const order = new Map(ceo.filter((r) => num(r[0]) !== null).map((r, i) => [text(r[1]).toLowerCase(), i]));

  return {
    sample: !madeUp.length ? "" : madeUp.length === depts.length ? "Sample data, all numbers are made up." : `Still sample data: ${madeUp.join(", ")}.`,
    date,
    top,
    numbers: picked.length ? picked : depts.flatMap((d) => d.measures.slice(0, 1)),
    teams: depts
      .map((d) => ({
        team: d.team,
        goal: d.measures[0] ?? null,
        stuck: section(d.rows, 3).filter((r) => /^(blocked|missed target)$/i.test(text(r[3]))).length,
        reported: d.date === date,
        date: d.date,
      }))
      .sort((a, b) => (order.get(a.team.toLowerCase()) ?? 99) - (order.get(b.team.toLowerCase()) ?? 99)),
    notes: depts
      .flatMap((d) =>
        section(d.rows, 4).map((r): Note => ({ team: d.team, what: text(r[1]), details: text(r[2]), type: text(r[3]), who: text(r[4]), date: day(r[5]) })),
      )
      .sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999")),
    problem: depts.length ? "" : "No department sheets were found in the workbook. Each sheet needs the heading “1. Top things…” in column A.",
  };
}

let last: { key: string; sheets: Awaited<ReturnType<typeof readWorkbook>> } | null = null;

export async function loadToday(): Promise<Today> {
  const file = FILE || SAMPLE;
  const now = today();
  try {
    const { mtimeMs, size } = await stat(file);
    const key = `${file}|${mtimeMs}|${size}`;
    if (last?.key !== key) last = { key, sheets: await readWorkbook(await readFile(file)) };
    return parseDepartments(last.sheets, !FILE, now);
  } catch (e) {
    console.error("Department workbook could not be read:", (e as Error).message);
    // Keep showing the last good version while Excel or OneDrive holds the file
    const problem = "The department workbook can't be read right now. Check that it is in its folder and closed, then reload.";
    if (last) return { ...parseDepartments(last.sheets, !FILE, now), problem };
    return { sample: "", date: now, top: [], numbers: [], teams: [], notes: [], problem };
  }
}
