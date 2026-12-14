// Builds tests/fixtures/sample-weekly-update.docx: two weeks in the team's Weekly Status Update format.
import { writeFileSync } from "node:fs";
import { Document, Packer, Paragraph, Table, TableRow, TableCell, TextRun, WidthType } from "docx";

const P = (t, bold) => new Paragraph({ children: [new TextRun({ text: t, bold })] });
const B = (t) => new Paragraph({ text: t, bullet: { level: 0 } });
const row = (cells) => new TableRow({ children: cells.map((c) => new TableCell({ children: (Array.isArray(c) ? c : [c]).map((x) => P(x)) })) });
const table = (rows) => new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [row(["No", "Project/Product", "Expected outcomes or key deliverables"]), ...rows.map(row)] });

const week = (n, title, items, plan, support) => [
  P(`Weekly Updates: Week ${n}/${title}`, true),
  P("1. Last week update", true),
  ...items.flatMap(([proj, ...lines]) => [P(proj, true), ...lines.map(B)]),
  P("2. This Week's Priorities", true),
  table(plan),
  P("Fears, Uncertainties, Doubts: None"),
  P(`Support & Escalations: ${support}`),
];

const doc = new Document({
  sections: [{
    children: [
      P("Weekly Status Update – UI/UX Design", true),
      P("Job title: UI/UX Designer | Department: UI/UX Design"),
      ...week(6, "Dec 14 (Dec 7 – Dec 13, 2026)", [
        ["1.1 Income Protection", "Completed the new feature design end to end.", "Front end – customer-facing screens"],
        ["1.2 M-PESA Academy", "Addressed all review comments. Development started on the platform."],
        ["1.3 SuperApp Water Payment", "UAT execution 95% and pass rate 86%.", "Target go-live date: Dec 20, 2026"],
        ["1.4 PayToll with M-PESA", "Missed target: design sign-off pushed from Dec 5 to Dec 18."],
      ], [
        ["1", "Outstanding review comments", "Close remaining comments across projects"],
        ["2", "M-PESA Lehulum – New P2 Items", "Start the designs for the new P2 items / Share flows by Dec 18"],
      ], "Need product sign-off on Lehulum P2 scope."),
      ...week(5, "Dec 7 (Nov 30 – Dec 6, 2026)", [
        ["1.1 M-PESA Academy", "Finalized the training platform for development handover."],
        ["1.2 Income Protection", "Worked on back office dashboard screens."],
      ], [
        ["1", "Income Protection", "Complete front end and back office designs"],
        ["2", "M-PESA Academy", "Hand over to development"],
      ], "None"),
    ],
  }],
});
writeFileSync("tests/fixtures/sample-weekly-update.docx", await Packer.toBuffer(doc));
console.log("written");
