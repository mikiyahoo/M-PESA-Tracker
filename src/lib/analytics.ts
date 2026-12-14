// Dashboard calculations, ported from the prototype.
import { STATUS, STATUS_KEYS, type StatusKey, type WeekContent } from "./report";

const STOP = new Set(
  "m pesa mpesa app the and for of to on with ui ux design designs new a in updates update screens screen feature features via".split(" "),
);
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
