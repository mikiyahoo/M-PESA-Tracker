// Built-in reader for the team's Weekly Status Update Word format. No AI needed.
// Ported from the prototype; used when no Claude API key is configured.
import { normalizeWeek, STATUS, type ExtractResult, type StatusKey, type WeekContent } from "./report";
import { ymd } from "./weeks";

/** Convert mammoth's simple HTML into lines; tables become "| a | b |" rows. */
export function htmlToText(html: string): string {
  const decode = (s: string) =>
    s
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, " ")
      .trim();
  let out = html;
  out = out.replace(/<table[\s\S]*?<\/table>/gi, (t) => {
    const rows = [...t.matchAll(/<tr[\s\S]*?<\/tr>/gi)].map((r) => {
      const cells = [...r[0].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => {
        const parts = [...c[1].matchAll(/<(p|li)[^>]*>([\s\S]*?)<\/\1>/gi)].map((p) => decode(p[2])).filter(Boolean);
        return (parts.length ? parts.join(" / ") : decode(c[1])).replace(/\|/g, "/");
      });
      return "| " + cells.join(" | ") + " |";
    });
    return "\n" + rows.join("\n") + "\n";
  });
  out = out.replace(/<ol[^>]*>([\s\S]*?)<\/ol>/gi, (_, inner: string) => inner.replace(/<li[^>]*>/gi, "\n# "));
  out = out.replace(/<li[^>]*>/gi, "\n- ");
  out = out.replace(/<\/(p|h\d|li|ul|ol|div)>|<br\s*\/?>/gi, "\n");
  return out
    .split("\n")
    .map((l) => {
      if (l.startsWith("| ")) return l;
      const m = /^(# |- )/.exec(l);
      const body = decode(m ? l.slice(2) : l);
      return body ? (m ? m[1] : "") + body : "";
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const MONTHS: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
const MRE = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?\\s*,?\\s*\\d{1,2}(?:\\s*,?\\s*\\d{4})?";

function findDate(s: string, year: number) {
  const m = /(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*,?\s*(\d{1,2})(?:\s*,?\s*(\d{4}))?/i.exec(s || "");
  if (!m) return "";
  return ymd(new Date(m[3] ? +m[3] : year, MONTHS[m[1].toLowerCase()], +m[2]));
}

type RawItem = { project: string; lines: string[]; achievements: string[]; missed: boolean; status?: StatusKey };

/** "Project [Completed]" (as this app exports it) → project name + status. */
function splitStatusTag(t: string): { project: string; status?: StatusKey } {
  const m = /^(.*?)\s*\[([^\]]+)\]\s*$/.exec(t);
  const key = m && (Object.keys(STATUS) as StatusKey[]).find((k) => STATUS[k][0].toLowerCase() === m[2].trim().toLowerCase());
  return key ? { project: m![1], status: key } : { project: t };
}

/** Status the wording points to. `strict` skips words that often just describe a feature. */
function statusOf(text: string, strict = false): StatusKey | null {
  const low = text.toLowerCase();
  if (/missed (the |its |our )?target\b|rollback|rolled back|pushed (from|to)|not started|failed|delayed|not concluded/.test(low)) return "missed";
  if (/(went live|is live|live today|go live today|launched|rollout completed|rolled out|production rollout)/.test(low)) return "live";
  if (!strict && /\b(uat|beta|testing)\b/.test(low)) return "testing";
  if (/development (started|ongoing|progress)|in development|handed over/.test(low)) return "in_development";
  if (strict) return null;
  if (/complete|finali[sz]ed|\bdone\b|sign-?off/.test(low)) return "completed";
  if (/\bdelivered\b/.test(low)) return "delivered";
  return null;
}

function finishItem(a: RawItem, year: number) {
  const all = a.lines.join(" ");
  const metrics: { label: string; value: string }[] = [];
  const env = /beta/i.test(all) ? "Beta" : "UAT";
  // "execution 95%" or "95% execution"
  const ex = /execution(?: rate)?(?: is)?\s*:?\s*(\d+(?:\.\d+)?)\s*%/i.exec(all) || /(\d+(?:\.\d+)?)\s*%\s*execution/i.exec(all);
  const ps = /pass(?: rate)?(?: is)?\s*:?\s*(\d+(?:\.\d+)?)\s*%/i.exec(all) || /(\d+(?:\.\d+)?)\s*%\s*pass/i.exec(all);
  if (ex) metrics.push({ label: env + " execution", value: ex[1] + "%" });
  if (ps) metrics.push({ label: env + " pass", value: ps[1] + "%" });
  // A "Key achievement" line says where the item stands. The other lines then only count when they
  // are unmistakable, so describing a feature ("shows missed targets, items done") sets no status.
  const st: StatusKey =
    a.status ??
    (a.missed
      ? "missed"
      : a.achievements.length
        ? (statusOf(a.achievements.join(" ")) ?? statusOf(all, true) ?? (metrics.length ? "testing" : "in_progress"))
        : (statusOf(all) ?? "in_progress"));
  const pt = new RegExp("pushed from\\s+(" + MRE + ")[^.]*?to\\s+(" + MRE + ")", "i").exec(all);
  const tg = new RegExp("(?:target go-?live date|go-?live|live|planned to go live on)\\s*:?\\s*(?:on\\s+)?(" + MRE + ")", "i").exec(all);
  return {
    project: a.project,
    summary: a.lines[0] || "",
    items: a.lines.slice(1),
    status: st,
    metrics,
    targetDate: findDate(pt ? pt[2] : tg ? tg[1] : "", year),
    previousTarget: pt ? pt[1].trim() : "",
  };
}

// normalizeWeek finds "high priority" in the words afterwards
type LocalWeek = Omit<WeekContent, "accomplishments" | "plan"> & {
  accomplishments: Omit<WeekContent["accomplishments"][number], "high">[];
  plan: Omit<WeekContent["plan"][number], "high">[];
} & { author: string | null; jobTitle: string | null; department: string | null; periodStart: string | null };

export function parseLocal(text: string): LocalWeek {
  const lines = text
    .split("\n")
    .map((l) => l.replace(/ /g, " ").trim())
    .filter(Boolean);
  const out: LocalWeek = {
    author: null,
    jobTitle: null,
    department: null,
    weekNo: "",
    periodStart: null,
    accomplishments: [],
    challenges: [],
    plan: [],
    personal: "",
  };
  let year: number | null = null;
  for (const l of lines) {
    const d = /Weekly\s+Status\s+Update\s*[–—-]\s*(.+)/i.exec(l);
    if (d && !out.department) out.department = d[1].trim();
    const jt = /Job title:\s*([^|]+)/i.exec(l);
    if (jt) out.jobTitle = jt[1].trim();
    const dp = /Department:\s*(.+)$/i.exec(l);
    if (dp) out.department = dp[1].trim();
    const w = /Weekly\s+Updates?\s*:?\s*(Week\s*\d+)?[^(]*\(([^)]*)\)/i.exec(l);
    if (w && !out.periodStart) {
      out.weekNo = (w[1] || "").replace(/\s+/, " ");
      const ym = /(\d{4})/.exec(w[2]);
      year = ym ? +ym[1] : new Date().getFullYear();
      out.periodStart = findDate(w[2], year) || null;
    }
  }
  const yr = year ?? new Date().getFullYear();
  const strip = (l: string) => l.replace(/^(#|-|•|▪|◦|\*|\d+(?:\.\d+)*\.?)\s*/, "").trim();
  const LABEL = /^(key achievements?|progress against priorities|progress(?=\s*:)|missed targets?|pending actions?)\b\s*:?\s*/i;
  let mode = "";
  let cur: RawItem | null = null;
  const raw: RawItem[] = [];
  for (const l of lines) {
    // Title lines only: a bullet may mention "weekly status updates" too
    if (/^(#\s*)?weekly\s+(updates?\s*:|status\s+update\b)/i.test(l) || /^(job title|department)\s*:/i.test(l)) continue;
    const t0 = strip(l);
    if (/^last\s+week'?s?\s+update/i.test(t0)) {
      mode = "acc";
      continue;
    }
    if (/^this\s+week\S*\s+priorities/i.test(t0)) {
      mode = "plan";
      continue;
    }
    let mm = /^(fears,?\s*uncertainties,?\s*(?:and\s*)?doubts|support\s*(?:&|and)\s*escalations?|support)\s*:?\s*(.*)$/i.exec(t0);
    if (mm) {
      mode = /fears/i.test(mm[1]) ? "risk" : "support";
      const rest = mm[2].trim();
      if (rest && !/^none\.?$/i.test(rest))
        out.challenges.push({ title: rest.slice(0, 90), detail: rest.length > 90 ? rest : "", kind: mode as "risk" | "support" });
      continue;
    }
    mm = /^personal\s*:\s*(.*)$/i.exec(t0);
    if (mm) {
      out.personal = mm[1].trim();
      mode = "personal";
      continue;
    }
    if (mode === "plan") {
      // "| 1 | Project | Outcomes |" from Word tables, or "1 | Project | Outcomes" from PDFs and pasted text
      const row = l.startsWith("|") ? l : /^\d+\s*\|/.test(l) ? "| " + l + (l.trim().endsWith("|") ? "" : " |") : "";
      if (row) {
        const cells = row
          .split("|")
          .slice(1, -1)
          .map((c) => c.trim());
        if (cells.length >= 3 && cells[1] && !/^project/i.test(cells[1])) {
          const items = cells[2]
            .split(/\s+\/\s+|;\s*/)
            .map((s) => s.replace(/^[-•.\s]+/, "").trim())
            .filter((s) => s && !/^due\s/i.test(s));
          const dm = new RegExp("(?:live|due|by|on)\\s+(" + MRE + ")", "i").exec(cells[2]);
          out.plan.push({ project: cells[1], items, due: dm ? findDate(dm[1], yr) : "" });
        }
      }
      continue;
    }
    if (mode === "acc") {
      const isBullet = /^(-|•|▪|◦|\*)\s/.test(l);
      const isOrdered = /^(#|\d+(?:\.\d+)+\.?)\s/.test(l);
      let t = t0;
      if (!t) continue;
      const lab = LABEL.exec(t);
      let missedLabel = false;
      if (lab) {
        missedLabel = /missed/i.test(lab[1]);
        t = t.slice(lab[0].length).trim();
        if (!t) {
          if (cur && missedLabel) cur.missed = true;
          continue;
        }
      }
      const heading = !lab && (isOrdered || (!isBullet && t.length <= 90 && !/[.;%]$/.test(t) && !/%/.test(t)));
      if (heading) {
        const tag = splitStatusTag(t.replace(/:\s*$/, ""));
        cur = { project: tag.project, status: tag.status, lines: [], achievements: [], missed: false };
        raw.push(cur);
        continue;
      }
      if (!cur) {
        cur = { project: "General", lines: [], achievements: [], missed: false };
        raw.push(cur);
      }
      cur.lines.push((missedLabel ? "Missed target: " : "") + t);
      if (missedLabel) cur.missed = true;
      if (lab && /^key/i.test(lab[1])) cur.achievements.push(t);
      continue;
    }
    if (mode === "support" || mode === "risk") {
      if (!/^none\.?$/i.test(t0)) out.challenges.push({ title: t0.slice(0, 90), detail: t0.length > 90 ? t0 : "", kind: mode });
      continue;
    }
    if (mode === "personal") out.personal += (out.personal ? " " : "") + t0;
  }
  out.accomplishments = raw.filter((a) => a.lines.length).map((a) => finishItem(a, yr));
  return out;
}

/** Split the team format into weeks: each starts at "Weekly Updates: …". */
export function splitWeeks(text: string): { head: string; chunks: { title: string; text: string }[] } | null {
  const hits = [...text.matchAll(/Weekly\s+Updates?\s*:?[^\n]*/gi)];
  if (hits.length < 2) return null;
  return {
    head: text.slice(0, hits[0].index),
    chunks: hits.map((h, i) => ({
      title: h[0].trim().replace(/\s+/g, " "),
      text: text.slice(h.index, i + 1 < hits.length ? hits[i + 1].index : undefined),
    })),
  };
}

export function readLocally(text: string): ExtractResult {
  const split = splitWeeks(text);
  const parts = split ? split.chunks.map((c) => ({ title: c.title, text: split.head + "\n" + c.text })) : [{ title: "", text }];
  const parsed = parts.map((p) => ({ p, w: parseLocal(p.text) }));
  const first = parsed[0]?.w;
  return {
    author: first?.author ?? null,
    jobTitle: parsed.find((x) => x.w.jobTitle)?.w.jobTitle ?? null,
    department: parsed.find((x) => x.w.department)?.w.department ?? null,
    section: null,
    weeks: parsed.map(({ p, w }) => ({
      ...normalizeWeek(w),
      periodStart: w.periodStart,
      title: p.title || (w.weekNo ? w.weekNo : ""),
    })),
  };
}
