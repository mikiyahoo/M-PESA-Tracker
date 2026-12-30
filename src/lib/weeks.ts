// Date helpers. Weeks are keyed by their Monday as "YYYY-MM-DD" (local calendar dates, no time zone).
const pad = (n: number) => String(n).padStart(2, "0");
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseDate = (s: string | null | undefined) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || "");
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
};
export const monday = (d: Date) => {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
};
export const addDays = (d: Date, n: number) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const fmt = (d: Date) => `${MON[d.getMonth()]} ${d.getDate()}`;
export const fmtDate = (s: string) => {
  const d = parseDate(s);
  return d ? fmt(d) : s;
};
export const weekLabel = (k: string) => {
  const a = parseDate(k);
  if (!a) return k;
  const b = addDays(a, 6);
  return `${fmt(a)} – ${fmt(b)}, ${b.getFullYear()}`;
};
/** Weeks are counted inside a month: the one starting on its first Monday is week 1. So a month has four weeks, sometimes five. */
export const weekInMonth = (k: string) => Math.ceil((parseDate(k)?.getDate() ?? 0) / 7);
export const weekName = (k: string) => {
  const d = parseDate(k);
  return d ? `${d.toLocaleDateString("en-GB", { month: "long" })}, week ${weekInMonth(k)}` : k;
};
export const weekShort = (k: string) => fmtDate(k);
export const weekOf = (s: string) => {
  const d = parseDate(s);
  return d ? ymd(monday(d)) : null;
};
export const lastWeek = (now = new Date()) => ymd(addDays(monday(now), -7));
export const prevWeek = (k: string) => ymd(addDays(parseDate(k)!, -7));
export const nextWeek = (k: string) => ymd(addDays(parseDate(k)!, 7));
export const today = () => ymd(new Date());
