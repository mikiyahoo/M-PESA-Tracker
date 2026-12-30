import "server-only";
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  PageBreak,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import { STATUS, type PersonDTO, type ReportDTO } from "./report";
import { fmtDate, nextWeek, weekInMonth, weekLabel } from "./weeks";

// Word export in the team's Weekly Status Update format.
const RED = "C00000";
const run = (text: string, o: { bold?: boolean; color?: string; size?: number } = {}) =>
  new TextRun({ text, bold: o.bold, color: o.color, size: o.size, font: "Calibri" });
const p = (children: TextRun[], o: { spacingAfter?: number; bullet?: boolean } = {}) =>
  new Paragraph({ children, spacing: { after: o.spacingAfter ?? 80 }, bullet: o.bullet ? { level: 0 } : undefined });

const cellBorder = { style: BorderStyle.SINGLE, size: 4, color: "BFBFBF" };
const borders = { top: cellBorder, bottom: cellBorder, left: cellBorder, right: cellBorder };

function cell(children: Paragraph[], o: { header?: boolean; width?: number } = {}) {
  return new TableCell({
    children,
    borders,
    width: o.width ? { size: o.width, type: WidthType.PERCENTAGE } : undefined,
    shading: o.header ? { type: ShadingType.CLEAR, color: "auto", fill: RED } : undefined,
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
  });
}

function reportBlocks(person: PersonDTO, r: ReportDTO): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = [];
  const nm = nextWeek(r.week);
  out.push(
    p([run(`Weekly Updates: Week ${weekInMonth(r.week)}/${fmtDate(nm)} (${weekLabel(r.week)})`, { bold: true, color: RED, size: 26 })], {
      spacingAfter: 160,
    }),
  );
  out.push(p([run("1. Last week update", { bold: true, color: RED, size: 24 })], { spacingAfter: 120 }));
  if (!r.accomplishments.length) out.push(p([run("Nothing listed.")]));
  r.accomplishments.forEach((a, i) => {
    out.push(
      p([run(`1.${i + 1} ${a.project}`, { bold: true }), run(`  [${STATUS[a.status]?.[0] ?? a.status}]`, { color: "595959" })], {
        spacingAfter: 40,
      }),
    );
    if (a.summary) out.push(p([run(a.summary)], { bullet: true, spacingAfter: 40 }));
    a.items.forEach((x) => out.push(p([run(x)], { bullet: true, spacingAfter: 40 })));
    if (a.high) out.push(p([run("High priority", { bold: true })], { bullet: true, spacingAfter: 40 }));
    const meta = [
      ...a.metrics.map((m) => `${m.label}: ${m.value}`),
      a.targetDate ? `Target: ${fmtDate(a.targetDate)}${a.previousTarget ? ` (moved from ${a.previousTarget})` : ""}` : "",
    ].filter(Boolean);
    if (meta.length) out.push(p([run(meta.join(" · "), { color: "595959", size: 20 })], { spacingAfter: 80 }));
  });

  out.push(p([run(`2. This Week's Priorities (${weekLabel(nm)})`, { bold: true, color: RED, size: 24 })], { spacingAfter: 120 }));
  const head = new TableRow({
    tableHeader: true,
    children: [
      cell([p([run("No", { bold: true, color: "FFFFFF" })])], { header: true, width: 8 }),
      cell([p([run("Project/Product", { bold: true, color: "FFFFFF" })])], { header: true, width: 32 }),
      cell([p([run("Expected outcomes or key deliverables", { bold: true, color: "FFFFFF" })])], { header: true, width: 60 }),
    ],
  });
  const rows = r.plan.map(
    (pl, i) =>
      new TableRow({
        children: [
          cell([new Paragraph({ alignment: AlignmentType.CENTER, children: [run(String(i + 1), { bold: true })] })], { width: 8 }),
          cell([p([run(pl.project)])], { width: 32 }),
          cell(
            [
              ...(pl.items.length > 1 ? pl.items.map((x) => p([run(x)], { bullet: true, spacingAfter: 20 })) : [p([run(pl.items[0] || "")])]),
              ...(pl.high ? [p([run("High priority", { bold: true })])] : []),
              ...(pl.due ? [p([run(`Due ${fmtDate(pl.due)}`, { bold: true })])] : []),
            ],
            { width: 60 },
          ),
        ],
      }),
  );
  out.push(new Table({ rows: [head, ...rows], width: { size: 100, type: WidthType.PERCENTAGE } }));

  const fud = r.challenges.filter((c) => c.kind === "risk");
  const sup = r.challenges.filter((c) => c.kind !== "risk");
  const join = (xs: typeof fud) => (xs.length ? xs.map((x) => x.title + (x.detail ? ` – ${x.detail}` : "")).join("; ") : "None");
  out.push(new Paragraph({ spacing: { before: 200, after: 80 }, children: [run("Fears, Uncertainties, Doubts: ", { bold: true }), run(join(fud))] }));
  out.push(p([run("Support & Escalations: ", { bold: true }), run(join(sup))]));
  if (r.personal) out.push(p([run("Personal: ", { bold: true }), run(r.personal)]));
  return out;
}

function personHeader(person: PersonDTO): Paragraph[] {
  return [
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { after: 120 },
      children: [run(`Weekly Status Update – ${person.department}`, { bold: true, color: RED, size: 32 })],
    }),
    p([run("Name: ", { bold: true }), run(person.name)]),
    p(
      [
        run("Job title: ", { bold: true }),
        run(person.jobTitle || "—"),
        run("  |  Department: ", { bold: true }),
        run(person.department + (person.section ? ` · ${person.section}` : "")),
      ],
      { spacingAfter: 240 },
    ),
  ];
}

/** One person's reports (newest first), in the team format. */
export async function personDoc(person: PersonDTO, reports: ReportDTO[]): Promise<Buffer> {
  const children: (Paragraph | Table)[] = [...personHeader(person)];
  reports.forEach((r, i) => {
    if (i) children.push(new Paragraph({ children: [new PageBreak()] }));
    children.push(...reportBlocks(person, r));
  });
  return Packer.toBuffer(new Document({ creator: "Weekly Report Tracker", title: `Weekly Status Update – ${person.name}`, sections: [{ children }] }));
}

/** A department's week: one section per person who submitted, plus who hasn't. */
export async function teamDoc(title: string, week: string, entries: { person: PersonDTO; report: ReportDTO | null }[]): Promise<Buffer> {
  const children: (Paragraph | Table)[] = [
    new Paragraph({ heading: HeadingLevel.TITLE, children: [run(title, { bold: true, color: RED, size: 36 })] }),
    p([run(`Week of ${weekLabel(week)}`, { color: "595959" })], { spacingAfter: 200 }),
  ];
  const missing = entries.filter((e) => !e.report);
  const submitted = entries.filter((e) => e.report);
  children.push(p([run(`${submitted.length} of ${entries.length} updates submitted.`, { bold: true })]));
  if (missing.length) children.push(p([run("Not submitted: ", { bold: true }), run(missing.map((m) => m.person.name).join(", "))]));
  for (const e of submitted) {
    children.push(new Paragraph({ children: [new PageBreak()] }));
    children.push(...personHeader(e.person), ...reportBlocks(e.person, e.report!));
  }
  return Packer.toBuffer(new Document({ creator: "Weekly Report Tracker", title, sections: [{ children }] }));
}
