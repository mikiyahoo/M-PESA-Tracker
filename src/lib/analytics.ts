// Dashboard calculations, ported from the prototype.
import { DONE, STATUS, STATUS_KEYS, type StatusKey, type WeekContent } from "./report";
import { addDays, parseDate, ymd } from "./weeks";

const STOP = new Set("m pesa mpesa app the and for of to on with ui ux design designs new a in updates update screens screen feature features via".split(" "));
const tokens = (s: string) =>
  new Set(
    String(s || "")
      .toLowerCase()
      .replace(/[^a-z0-9ሀ-፿ ]+/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2 && !STOP.has(w)),
  );

export type FollowThrough = {
  res: { project: string; hit: boolean; miss: boolean }[];
  done: number;
  total: number;
};

/** Did last week's priorities show up in this week's update? Matched by project-name words. */
export function followThrough(prev: WeekContent | null | undefined, cur: WeekContent | null | undefined): FollowThrough | null {
  if (!prev || !cur || !prev.plan.length) return null;
  const acc = cur.accomplishments.map((a) => ({
    t: tokens(`${a.project} ${a.summary} ${a.items.join(" ")}`),
    miss: a.status === "missed",
  }));
  const res = prev.plan.map((p) => {
    const t = tokens(p.project);
    const m = acc.filter((s) => [...t].some((w) => s.t.has(w)));
    return { project: p.project, hit: m.some((x) => !x.miss), miss: m.length > 0 && m.every((x) => x.miss) };
  });
  return { res, done: res.filter((r) => r.hit).length, total: res.length };
}

export function statusCounts(r: Pick<WeekContent, "accomplishments"> | null | undefined) {
  const c = Object.fromEntries(STATUS_KEYS.map((k) => [k, 0])) as Record<StatusKey, number>;
  (r?.accomplishments || []).forEach((a) => {
    c[a.status in STATUS ? a.status : "in_progress"]++;
  });
  return c;
}

export const pct = (v: string | number) => {
  const n = parseFloat(String(v).replace("%", ""));
  return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : null;
};

export const LANES = { stuck: "Stuck or late", soon: "Due within 7 days", track: "On track", done: "Done" } as const;
export type Lane = keyof typeof LANES;
export type Priority = { id: string; who: string; project: string; lane: Lane; why: string; due: string };

/**
 * What a manager should look at first: anything marked high priority, plus work that is
 * blocked, missed, late or due within a week. `now` is the day to judge dates against.
 */
export function priorities(team: { id: string; who: string; r: WeekContent }[], now: string): Priority[] {
  const soon = ymd(addDays(parseDate(now)!, 7));
  const out: Priority[] = [];
  for (const { id, who, r } of team) {
    const mine: (Priority & { t: Set<string> })[] = [];
    const add = (project: string, due: string, high: boolean, status?: StatusKey) => {
      const done = !!status && DONE.has(status);
      const late = !!due && due < now && !done;
      const lane: Lane | null =
        status === "missed" || status === "blocked" || late ? "stuck" : done ? (high ? "done" : null) : due && due <= soon ? "soon" : high ? "track" : null;
      if (!lane) return;
      const why =
        status === "missed" || status === "blocked"
          ? STATUS[status][0].toLowerCase()
          : late
            ? "date has passed"
            : status
              ? STATUS[status][0].replace(/^(?!UAT)./, (c) => c.toLowerCase())
              : "planned this week";
      mine.push({ id, who, project, lane, why, due, t: tokens(project) });
    };
    r.accomplishments.forEach((a) => add(a.project, a.targetDate, a.high, a.status));
    for (const p of r.plan) {
      const t = tokens(p.project);
      const same = (x: { t: Set<string> }) => [...t].filter((w) => x.t.has(w)).length / Math.max(1, Math.min(t.size, x.t.size)) > 0.6;
      const known = mine.find(same);
      if (known) known.due ||= p.due;
      // Finished work with a follow-up in the plan is not urgent again unless it says so.
      else add(p.project, p.due, p.high);
    }
    for (const c of r.challenges) {
      const t = tokens(c.title);
      if (c.kind === "blocker" && c.title && !mine.some((x) => x.lane === "stuck" && [...t].some((w) => x.t.has(w))))
        mine.push({ id, who, project: c.title, lane: "stuck", why: "blocker", due: "", t });
    }
    out.push(...mine.map(({ t: _t, ...x }) => x));
  }
  return out.sort((a, b) => (a.due || "9").localeCompare(b.due || "9"));
}
