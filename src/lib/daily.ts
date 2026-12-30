// A team's daily report for the CEO's page, used by the server and the form.
import { z } from "zod";
import { STATUS_KEYS, type StatusKey } from "./report";

export const NEEDS = ["Decision", "Help", "Information"] as const;
export type Need = (typeof NEEDS)[number];
export const NEED_TEXT: Record<Need, string> = { Decision: "Needs a decision", Help: "Needs help", Information: "Nothing needed" };
export const KINDS = ["Blocker", "Challenge"] as const;
export const NOTE_TYPES = ["Win", "Risk", "Coming up", "Regulator"] as const;

const short = z.string().trim().max(200);
const long = z.string().trim().max(1000);
const day = z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]);
const amount = z.number().finite().nullable();

export const DailySchema = z.object({
  /** Challenges and blockers. `since` is the day the team first reported it; `kind` is empty for a line of the workbook. */
  top: z.array(z.object({ what: short, why: long, kind: z.enum([...KINDS, ""]).default(""), need: z.enum(NEEDS), who: short, due: day, since: day })).max(20),
  /** The first number is the team's main goal. Percentages are kept as fractions, like in Excel. */
  numbers: z
    .array(z.object({ name: short, meaning: long, unit: short, target: amount, now: amount, before: amount, better: z.enum(["Higher", "Lower"]) }))
    .max(20),
  projects: z.array(z.object({ name: short, next: long, status: z.enum(STATUS_KEYS as [StatusKey, ...StatusKey[]]), who: short, due: day })).max(20),
  notes: z.array(z.object({ what: short, details: long, type: short, who: short, date: day })).max(20),
});
export type Daily = z.infer<typeof DailySchema>;
export type DailyNumber = Daily["numbers"][number];

export type Health = "On track" | "At risk" | "Off track" | "";
/** Share of the target that counts as on track and at risk */
export type Limits = { good: number; fair: number };

export function healthOf(m: Pick<DailyNumber, "now" | "target" | "better">, limits: Limits): { share: number | null; health: Health } {
  const { now, target } = m;
  const share = target === null || now === null ? null : m.better === "Lower" ? (now === 0 ? 1 : target / now) : target === 0 ? null : now / target;
  return { share, health: share === null ? "" : share >= limits.good ? "On track" : share >= limits.fair ? "At risk" : "Off track" };
}

/** Leaves out lines nobody filled in. */
export const cleanDaily = (d: Daily): Daily => ({
  top: d.top.filter((x) => x.what.trim() || x.why.trim()),
  numbers: d.numbers.filter((x) => x.name.trim()),
  projects: d.projects.filter((x) => x.name.trim() || x.next.trim()),
  notes: d.notes.filter((x) => x.what.trim() || x.details.trim()),
});

const full = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 1 });
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 });
const percent = new Intl.NumberFormat("en-GB", { style: "percent", maximumFractionDigits: 2 });
export const showNumber = (n: number | null, unit: string) =>
  n === null ? "–" : unit === "%" ? percent.format(n) : (unit === "ETB" ? "ETB " : "") + (Math.abs(n) >= 1e6 ? compact : full).format(n);

/** A number as people type it: "1,215,000", or "98.2" for 98.2%. */
export const typedNumber = (n: number | null, unit: string) =>
  n === null ? "" : (unit === "%" ? +(n * 100).toFixed(6) : n).toLocaleString("en-US", { maximumFractionDigits: 6 });
/** null when empty, NaN when it isn't a number. */
export function readNumber(typed: string, unit: string): number | null {
  const t = typed.replace(/[\s%]|ETB/gi, "");
  if (!t) return null;
  if (!/^-?(\d+|\d{1,3}(,\d{3})+)(\.\d+)?$/.test(t)) return NaN;
  const n = Number(t.replace(/,/g, ""));
  return unit === "%" ? +(n / 100).toFixed(10) : n;
}
