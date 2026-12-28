// Shared report model, used by the server, the AI reader and the browser.
import { z } from "zod";

export const STATUS = {
  live: ["Live", "#1f6e33"],
  completed: ["Completed", "#39ad3e"],
  delivered: ["Delivered", "#6cc070"],
  testing: ["Testing (UAT / Beta)", "#2f7fd8"],
  in_development: ["In development", "#7a5cc7"],
  in_review: ["In review", "#e8a33a"],
  in_progress: ["In progress", "#8a9099"],
  missed: ["Missed target", "#df2936"],
  blocked: ["Blocked", "#8e1720"],
} as const;
export type StatusKey = keyof typeof STATUS;
export const STATUS_KEYS = Object.keys(STATUS) as StatusKey[];
export const DONE = new Set<StatusKey>(["live", "completed", "delivered"]);

export const CHALLENGE_KIND = {
  support: "Support & escalation",
  risk: "Fear, uncertainty, doubt",
  blocker: "Blocker",
} as const;
export type ChallengeKind = keyof typeof CHALLENGE_KIND;

export const ROLES = ["employee", "manager", "admin"] as const;
export type Role = (typeof ROLES)[number];

const dateStr = z.string(); // "YYYY-MM-DD" or ""

export const MetricSchema = z.object({ label: z.string(), value: z.string() });

export const AccomplishmentSchema = z.object({
  project: z.string(),
  summary: z.string(),
  items: z.array(z.string()),
  status: z.enum(STATUS_KEYS as [StatusKey, ...StatusKey[]]),
  metrics: z.array(MetricSchema),
  targetDate: dateStr,
  previousTarget: z.string(),
  high: z.boolean().default(false),
});

export const ChallengeSchema = z.object({
  title: z.string(),
  detail: z.string(),
  kind: z.enum(["support", "risk", "blocker"]),
});

export const PlanSchema = z.object({
  project: z.string(),
  items: z.array(z.string()),
  due: dateStr,
  high: z.boolean().default(false),
});

/** The content of one person's update for one week. */
export const WeekContentSchema = z.object({
  weekNo: z.string(),
  accomplishments: z.array(AccomplishmentSchema),
  challenges: z.array(ChallengeSchema),
  plan: z.array(PlanSchema),
  personal: z.string(),
});
export type WeekContent = z.infer<typeof WeekContentSchema>;
export type Accomplishment = z.infer<typeof AccomplishmentSchema>;
export type Challenge = z.infer<typeof ChallengeSchema>;
export type PlanItem = z.infer<typeof PlanSchema>;

/** A week as edited in the submit form (week = Monday, YYYY-MM-DD). */
export const DraftWeekSchema = WeekContentSchema.extend({
  week: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  source: z.string(),
});
export type DraftWeek = z.infer<typeof DraftWeekSchema>;

export const SaveRequestSchema = z.object({
  profile: z.object({
    name: z.string().max(120),
    jobTitle: z.string().max(120),
    departmentId: z.string().min(1),
    section: z.string().max(120),
  }),
  weeks: z.array(DraftWeekSchema).min(1).max(26),
  uploadId: z.string().nullable().optional(),
});
export type SaveRequest = z.infer<typeof SaveRequestSchema>;

/** What the reader returns for a file: profile hints plus every week found. */
export type ExtractResult = {
  author: string | null;
  jobTitle: string | null;
  department: string | null;
  section: string | null;
  weeks: (WeekContent & { periodStart: string | null; title: string })[];
};

/** A saved report as sent to the browser. */
export type ReportDTO = WeekContent & {
  id: string;
  userId: string;
  week: string;
  source: string;
  submittedAt: string;
  hasFile: boolean;
};
export type PersonDTO = {
  id: string;
  name: string;
  email: string;
  jobTitle: string;
  department: string;
  departmentId: string | null;
  section: string;
  role: Role;
};
export type TeamData = { people: PersonDTO[]; reports: ReportDTO[]; departments: { id: string; name: string }[] };

/** Marked high priority in the form, or said so in the report's own words. */
const saysHigh = (...text: string[]) => /\b(high(est)?[- ]priority|top[- ]priority|urgent)\b/i.test(text.join(" "));
const isHighLabel = (x: string) => /^(high[- ]priority|urgent)[.!]?$/i.test(x.trim());

/** A week as a reader returns it: parts may be missing, and "high priority" is still only in the words. */
export type LooseWeek = Partial<Omit<WeekContent, "accomplishments" | "challenges" | "plan">> & {
  accomplishments?: Partial<Accomplishment>[];
  challenges?: Partial<Challenge>[];
  plan?: Partial<PlanItem>[];
};

/** Make loosely-shaped data (AI output, old records) safe to render and save. */
export function normalizeWeek(w: LooseWeek | null | undefined): WeekContent {
  const s = (v: unknown) => (v == null ? "" : String(v));
  const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
  const words = (v: unknown) => arr<unknown>(v).map(s).filter(Boolean);
  const list = (v: unknown) => words(v).filter((x) => !isHighLabel(x));
  return {
    weekNo: s(w?.weekNo),
    personal: s(w?.personal),
    accomplishments: arr<Partial<Accomplishment>>(w?.accomplishments).map((a) => ({
      project: s(a.project),
      summary: s(a.summary),
      items: list(a.items),
      status: (a.status && a.status in STATUS ? a.status : "in_progress") as StatusKey,
      metrics: arr<{ label?: unknown; value?: unknown }>(a.metrics)
        .filter((m) => m && m.label)
        .map((m) => ({ label: s(m.label), value: s(m.value) })),
      targetDate: isoDate(s(a.targetDate)),
      previousTarget: s(a.previousTarget),
      high: a.high ?? saysHigh(s(a.project), s(a.summary), ...words(a.items)),
    })),
    challenges: arr<Partial<Challenge>>(w?.challenges).map((c) => ({
      title: s(c.title),
      detail: s(c.detail),
      kind: (c.kind && c.kind in CHALLENGE_KIND ? c.kind : "support") as ChallengeKind,
    })),
    plan: arr<Partial<PlanItem> & { detail?: string }>(w?.plan).map((p) => ({
      project: s(p.project),
      items: list(p.items).length ? list(p.items) : p.detail ? [s(p.detail)] : [],
      due: isoDate(s(p.due)),
      high: p.high ?? saysHigh(s(p.project), s(p.detail), ...words(p.items)),
    })),
  };
}

function isoDate(v: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "";
}

/** Drop blank rows before saving. */
export function cleanWeek(w: WeekContent): WeekContent {
  return {
    weekNo: w.weekNo.trim(),
    personal: w.personal.trim(),
    accomplishments: w.accomplishments.filter((a) => a.project.trim() || a.summary.trim()),
    challenges: w.challenges.filter((c) => c.title.trim() || c.detail.trim()),
    plan: w.plan.filter((p) => p.project.trim() || p.items.length),
  };
}
