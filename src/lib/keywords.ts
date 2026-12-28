// Finds the few words in a line that carry the news, so slides and reports can show them in bold.

/** Strongest first. Each is added only while the bold part stays small. */
const RULES: RegExp[] = [
  // An opening label: "Messages covered:"
  /^[^:.;,"“(]{3,42}:(?=\s)/gu,
  // Links
  /\b(?:https?:\/\/)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|app|et|org|net|io)\b(?:\/[^\s,;)]*)?/giu,
  // Figures with what they count: "92%", "5 customer segments", "ETB 35,000–50,000", "18 of 30 screens"
  /(?<![\p{L}\d.:/-])(?:(?:ETB|USD|Birr) )?\d+(?:[.,:]\d+)*(?:–\d+(?:[.,]\d+)*)?(?:%|-[a-z]+)?(?![\p{L}\d])(?: of \d+)?(?: (?:ETB|USD)\b|(?: (?!(?:and|or|of|to|in|on|for|with|by|at|the|a|an|per|is|are|was|were|from|as|so|but|up|have|had|has|that|this)\b)\p{Ll}[\p{Ll}-]+){0,2})/gu,
  // Results
  /(?<![\p{L}-])(?:completed|delivered|approved|launched|live|finali[sz]ed|signed off|ready|blocked|missed|delayed|waiting|removed|end to end)(?![\p{L}-])/giu,
  // Names of two words or more: "Weekly Status Update", "Send to Bank"
  /(?<![\p{L}\d-])\p{Lu}[\p{L}\d-]*(?: (?:(?:to|of|on|for) )?\p{Lu}[\p{L}\d-]*)+/gu,
  // One-word names inside a sentence: "Figma", "Vercel". Short codes like PIN are left alone, and so is M-PESA: it is everywhere.
  /(?<=[\p{Ll}\d,;:)"”] |\()(?!M-PESA)\p{Lu}[\p{L}\d]*\p{Ll}[\p{L}\d]{2,}(?![\p{L}\d-])/gu,
];
const QUOTED = /"[^"]{2,60}"|“[^”]{2,60}”/gu;
/** At most this share of a line is bold; past it, nothing stands out. */
const LIMIT = 0.42;

export type Part = { text: string; key: boolean };

export function keyParts(text: string): Part[] {
  const spans: [number, number][] = [];
  let used = 0;
  const add = (list: [number, number][], whole: boolean) => {
    const free = list.filter(([a, b]) => !spans.some(([x, y]) => a < y && b > x));
    const size = free.reduce((n, [a, b]) => n + b - a, 0);
    if (whole && used + size > text.length * LIMIT) return;
    for (const [a, b] of free) {
      if (used + b - a > text.length * LIMIT) continue;
      spans.push([a, b]);
      used += b - a;
    }
  };
  const find = (re: RegExp) => [...text.matchAll(re)].map((m): [number, number] => [m.index, m.index + m[0].length]);
  const quotes = find(QUOTED);
  const outsideQuotes = (list: [number, number][]) => list.filter(([a, b]) => !quotes.some(([x, y]) => a < y && b > x));
  // Quoted wording is bold all together or not at all: half a list of messages in bold looks like a mistake.
  // A long name that did not fit is left plain, never bolded in pieces.
  const names = find(RULES[RULES.length - 2]);
  RULES.forEach((re, i) => {
    const single = i === RULES.length - 1;
    if (i === RULES.length - 2) add(quotes, true);
    add(
      outsideQuotes(find(re)).filter(([a, b]) => !single || !names.some(([x, y]) => a < y && b > x)),
      false,
    );
  });

  const parts: Part[] = [];
  let at = 0;
  for (const [a, b] of spans.sort((x, y) => x[0] - y[0])) {
    if (a > at) parts.push({ text: text.slice(at, a), key: false });
    parts.push({ text: text.slice(a, b), key: true });
    at = b;
  }
  if (at < text.length) parts.push({ text: text.slice(at), key: false });
  return parts;
}
