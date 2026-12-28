import "server-only";
import { demoMode } from "@/auth";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { parseLocal, readLocally, splitWeeks } from "./local-reader";
import { ollamaCapabilities, ollamaChat, ollamaModel, OllamaError } from "./ollama";
import { pdfToText } from "./pdf-text";
import { normalizeWeek, STATUS_KEYS, type ExtractResult, type StatusKey } from "./report";
import { today } from "./weeks";

export type AiProvider = "claude" | "ollama";
const claudeKey = () => !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
/** AI_PROVIDER picks one explicitly; otherwise Claude when a key is set, else Ollama when OLLAMA_MODEL is set. */
export function aiProvider(): AiProvider | null {
  const p = (process.env.AI_PROVIDER || "").toLowerCase();
  if (p === "none" || demoMode) return null; // a public demo must not run up a bill
  if (p === "claude") return claudeKey() ? "claude" : null;
  if (p === "ollama") return ollamaModel() ? "ollama" : null;
  return claudeKey() ? "claude" : ollamaModel() ? "ollama" : null;
}
export const aiConfigured = () => aiProvider() !== null;
export const aiLabel = () => (aiProvider() === "claude" ? "Claude" : aiProvider() === "ollama" ? `the local AI model (${ollamaModel()})` : "");
const MODEL = () => process.env.ANTHROPIC_MODEL || "claude-opus-5-5";

let client: Anthropic | null = null;
const getClient = () => (client ??= new Anthropic());

export class AiError extends Error {
  constructor(
    public code: "rate_limited" | "refused" | "unreadable" | "api",
    message: string,
  ) {
    super(message);
  }
}

const WeekSchema = z.object({
  title: z.string().describe('The week heading as written, e.g. "Weekly Updates: Week 6/Dec 14 (Dec 7 – Dec 13, 2026)"'),
  weekNo: z.string().describe('e.g. "Week 6", or ""'),
  periodStart: z.string().nullable().describe("YYYY-MM-DD, first day of the week being reported on"),
  accomplishments: z.array(
    z.object({
      project: z.string(),
      summary: z.string().describe("One or two sentences of what happened"),
      items: z.array(z.string()),
      status: z.enum(STATUS_KEYS as [StatusKey, ...StatusKey[]]),
      metrics: z.array(z.object({ label: z.string(), value: z.string() })),
      targetDate: z.string().describe("YYYY-MM-DD or empty"),
      previousTarget: z.string().describe("Earlier date it was pushed from, as written, or empty"),
    }),
  ),
  challenges: z.array(z.object({ title: z.string(), detail: z.string(), kind: z.enum(["support", "risk", "blocker"]) })),
  plan: z.array(
    z.object({
      project: z.string(),
      items: z.array(z.string()),
      due: z.string().describe("YYYY-MM-DD or empty"),
    }),
  ),
  personal: z.string(),
});

// Shape Claude must return. Every field is required (nullable / empty when absent) for structured outputs.
const ExtractSchema = z.object({
  author: z.string().nullable().describe("Person's name if stated"),
  jobTitle: z.string().nullable(),
  department: z.string().nullable().describe('Department or business unit, e.g. from "Weekly Status Update – M-PESA Merchant Payment"'),
  section: z.string().nullable().describe("Section or team within the department"),
  weeks: z.array(WeekSchema).describe("One entry per week in the document, newest first"),
});

// Local models read one week per call (smaller, more reliable outputs).
const OneWeekSchema = z.object({
  author: z.string().nullable(),
  jobTitle: z.string().nullable(),
  department: z.string().nullable(),
  section: z.string().nullable(),
  week: WeekSchema,
});

const SYSTEM = `You read employees' Weekly Status Updates for a manager dashboard and return them as structured data.

The usual format: a title "Weekly Status Update – <Department>", "Job title:" and "Department:" lines, then for each week a heading "Weekly Updates: Week N/<date> (<period>)", a "1. Last week update" section with numbered projects, a "2. This Week's Priorities" table (No | Project/Product | Expected outcomes or key deliverables), then "Fears, Uncertainties, Doubts:", "Support & Escalations:" and sometimes "Personal:".

Rules:
- Use only what the document says. Never invent projects, dates, numbers or people.
- Return every week in the document, newest first. A document with no week headings is one week.
- Status: "live" for gone live, launched or rolled out; "completed" for completed, done or finalized; "delivered" for assets or videos handed over; "testing" for UAT, Beta or QA in progress; "in_development" for development ongoing or handed to developers; "in_review" for waiting on comments or review; "missed" when the text says Missed Target or that a date was pushed or missed; "blocked" when stuck waiting on someone; otherwise "in_progress".
- Put UAT/Beta execution and pass rates in metrics, with labels like "UAT execution", "UAT pass", "Beta execution", "Beta pass", and values like "95%".
- "None" under Fears or Support means no challenge. Support asks are kind "support", fears/uncertainties/doubts are "risk", blockers are "blocker".
- The input may be a photo, a scan or dictated notes: clean it up, merge repeats, drop fragments that make no sense. Keep Amharic product names as written.
- Dates without a year take the year of the reporting period. Use YYYY-MM-DD, or an empty string when there is no date.`;

export type ExtractInput =
  | { kind: "text"; text: string }
  | { kind: "pdf"; data: Buffer }
  | { kind: "image"; data: Buffer; mediaType: "image/jpeg" | "image/png" | "image/gif" | "image/webp" };

export async function extractWithClaude(input: ExtractInput): Promise<ExtractResult> {
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (input.kind === "pdf") content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: input.data.toString("base64") } });
  if (input.kind === "image") content.push({ type: "image", source: { type: "base64", media_type: input.mediaType, data: input.data.toString("base64") } });
  content.push({
    type: "text",
    text: `Today is ${today()}. Extract every week of this Weekly Status Update.` + (input.kind === "text" ? `\n\n<document>\n${input.text}\n</document>` : ""),
  });

  try {
    const res = await getClient().beta.messages.parse({
      model: MODEL(),
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM,
      output_config: { effort: "medium", format: betaZodOutputFormat(ExtractSchema) },
      messages: [{ role: "user", content }],
    });
    if (res.stop_reason === "refusal") throw new AiError("refused", "Claude declined to read this file.");
    if (res.stop_reason === "max_tokens") throw new AiError("unreadable", "This file has too many weeks to read at once. Upload fewer weeks at a time.");
    const out = res.parsed_output;
    if (!out) throw new AiError("unreadable", "Claude's reply could not be read.");
    return {
      author: out.author,
      jobTitle: out.jobTitle,
      department: out.department,
      section: out.section,
      weeks: out.weeks.map((w) => ({ ...normalizeWeek(w), periodStart: w.periodStart, title: w.title })),
    };
  } catch (e) {
    throw toAiError(e);
  }
}

export type SummaryInput = {
  person: string;
  jobTitle: string;
  department: string;
  section: string;
  lastWeek: unknown;
  support: unknown;
  priorities: unknown;
}[];

const SUMMARY_SYSTEM =
  "You write short, factual briefs for a manager about their team's week, using only the weekly status updates you are given. Plain text, no markdown symbols. Never invent anything.";
const summaryPrompt = (weekLabel: string, updates: SummaryInput) =>
  `Week: ${weekLabel}\n\nWrite 4 short parts with these headings on their own lines: "Headline" (one sentence on the most important result or risk, not the dates), "Progress" (3-5 lines, name people, mention go-lives and test rates), "Missed targets and support needed" (2-4 lines), "This week" (2-4 lines). Under 230 words.\n\n<updates>\n${JSON.stringify(updates)}\n</updates>`;

/** Team summary with whichever AI is configured. */
export async function summarizeTeam(weekLabel: string, updates: SummaryInput): Promise<string> {
  if (aiProvider() === "ollama") {
    try {
      const text = await ollamaChat([
        { role: "system", content: SUMMARY_SYSTEM },
        { role: "user", content: summaryPrompt(weekLabel, updates) },
      ]);
      return text.replace(/\*\*|^#+\s*/gm, "").trim();
    } catch (e) {
      throw toAiError(e);
    }
  }
  return summarizeWithClaude(weekLabel, updates);
}

async function summarizeWithClaude(weekLabel: string, updates: SummaryInput): Promise<string> {
  try {
    const res = await getClient().beta.messages.create({
      model: MODEL(),
      max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low" },
      system: SUMMARY_SYSTEM,
      messages: [
        {
          role: "user",
          content: summaryPrompt(weekLabel, updates),
        },
      ],
    });
    if (res.stop_reason === "refusal") throw new AiError("refused", "Claude declined to write this summary.");
    return res.content
      .map((b) => (b.type === "text" ? b.text : ""))
      .join("")
      .trim();
  } catch (e) {
    throw toAiError(e);
  }
}

/** Read a report with whichever AI is configured. */
export async function extractWithAI(input: ExtractInput): Promise<ExtractResult> {
  return aiProvider() === "ollama" ? extractWithOllama(input) : extractWithClaude(input);
}

async function extractWithOllama(input: ExtractInput): Promise<ExtractResult> {
  try {
    let text = "";
    let images: string[] | undefined;
    if (input.kind === "text") text = input.text;
    else if (input.kind === "pdf") {
      text = await pdfToText(input.data).catch(() => {
        throw new AiError("unreadable", "That PDF couldn't be opened. Check the file, or paste the text.");
      });
      if (text.replace(/\s/g, "").length < 40)
        throw new AiError(
          "unreadable",
          (await ollamaCapabilities()).includes("vision")
            ? "This PDF is a scan with no text in it. Upload a photo of each page instead, or the Word file."
            : "This PDF is a scan with no text in it, and the local AI model can't read images. Upload the Word file, or paste the text.",
        );
    } else {
      if (!(await ollamaCapabilities()).includes("vision"))
        throw new AiError("unreadable", `The local AI model (${ollamaModel()}) can't read photos. Upload the Word file or PDF, or paste the text.`);
      images = [input.data.toString("base64")];
    }

    // Small local models are less reliable than the built-in reader on files in the team format,
    // so use the model only for text the reader can't parse (free-form notes) and for photos.
    if (text) {
      const local = readLocally(text);
      if (local.weeks.length && local.weeks.every((w) => w.accomplishments.length + w.plan.length > 0)) return local;
    }

    // Text: one call per week. A photo: one call for what's on it.
    const split = text ? splitWeeks(text) : null;
    const parts = split ? split.chunks.map((c) => split.head + "\n" + c.text) : [text];
    const schema = z.toJSONSchema(OneWeekSchema);
    const out: ExtractResult = { author: null, jobTitle: null, department: null, section: null, weeks: [] };
    for (const part of parts) {
      const raw = await ollamaChat(
        [
          { role: "system", content: SYSTEM + "\n- Extract exactly one week: the first week in the input. Reply with JSON only." },
          {
            role: "user",
            content:
              `Today is ${today()}. Extract this Weekly Status Update.` +
              (part ? `\n\n<document>\n${part.slice(0, 40_000)}\n</document>` : " It is in the attached image."),
            images,
          },
        ],
        { schema },
      );
      let parsed: z.infer<typeof OneWeekSchema>;
      try {
        parsed = OneWeekSchema.parse(JSON.parse(raw));
      } catch {
        continue; // skip a week the model couldn't structure
      }
      out.author ??= parsed.author || null;
      out.jobTitle ??= parsed.jobTitle || null;
      out.department ??= parsed.department || null;
      out.section ??= parsed.section || null;
      out.weeks.push(guardLocalWeek(parsed.week, part));
    }
    if (!out.weeks.length) throw new AiError("unreadable", "The local AI model couldn't read that update. Try again, or fill in the form by hand.");
    out.weeks.sort((a, b) => (b.periodStart || "").localeCompare(a.periodStart || ""));
    return out;
  } catch (e) {
    throw toAiError(e);
  }
}

/**
 * Small local models drift: dates as "Dec 14", "None" for empty fields, invented test rates.
 * Take the week from its heading (deterministic), blank "None"s, and keep only test rates
 * whose number appears in the document.
 */
function guardLocalWeek(w: z.infer<typeof WeekSchema>, source: string) {
  const blank = (v: string) => (/^\s*(none|null|n\/a|na|-|nil|tbd)?\s*$/i.test(v) ? "" : v);
  const local = source ? parseLocal(source) : null;
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  const periodStart = local?.periodStart || (w.periodStart && iso.test(w.periodStart) ? w.periodStart : null);
  const inSource = (v: string) => {
    const n = /\d+(?:\.\d+)?/.exec(v)?.[0];
    return !!n && (!source || new RegExp(`(^|[^\\d.])${n.replace(".", "\\.")}\\s*%`).test(source));
  };
  const week = normalizeWeek({
    ...w,
    weekNo: local?.weekNo || (/^\d+$/.test(w.weekNo) ? `Week ${w.weekNo}` : blank(w.weekNo)),
    personal: blank(w.personal),
    accomplishments: w.accomplishments.map((a) => ({
      ...a,
      previousTarget: blank(a.previousTarget),
      metrics: a.metrics.filter((m) => inSource(m.value)),
    })),
    // drop empty items and section headings the model copied as items ("Fears, Uncertainties, Doubts:")
    challenges: w.challenges.filter((c) => {
      const t = blank(c.title).trim();
      const heading = /:$/.test(t) || /^(fears?|uncertaint|doubts?|support|escalation|challenges?|risks?)\b[\w\s,&]*:?$/i.test(t);
      return (t && !heading) || blank(c.detail).trim();
    }),
  });
  return { ...week, periodStart, title: w.title };
}

function toAiError(e: unknown): AiError {
  if (e instanceof AiError) return e;
  if (e instanceof OllamaError) return new AiError("api", e.message);
  if (e instanceof Anthropic.RateLimitError) return new AiError("rate_limited", "Too many requests right now. Wait a minute and try again.");
  if (e instanceof Anthropic.BadRequestError) return new AiError("unreadable", "Claude couldn't read that file: " + e.message);
  if (e instanceof Anthropic.AuthenticationError) return new AiError("api", "The Claude API key on the server is not valid.");
  if (e instanceof Anthropic.APIError) return new AiError("api", `Claude API error (${e.status}).`);
  if (e instanceof Anthropic.APIConnectionError) return new AiError("api", "Couldn't reach Claude. Try again.");
  console.error(e);
  return new AiError("api", "Couldn't read that update.");
}
