// Just enough of the Excel file format to write our workbook and to read it back after Excel has saved it.
import { DOMParser } from "@xmldom/xmldom";
import JSZip from "jszip";

export type Cell = string | number | null;
export type Styled = { v: Cell; s?: keyof typeof STYLE };
export type Sheet = {
  name: string;
  widths: number[];
  rows: { cells: (Styled | null)[]; height?: number }[];
  /** Column letter to the values offered in the cell. */
  lists?: Record<string, readonly string[]>;
  /** Column letter, the texts that get the colour, and which colour. */
  marks?: { col: string; texts: string[]; look: 0 | 1 | 2 | 3 }[];
  header?: boolean;
  tab?: boolean;
};

// Position in cellXfs below
const STYLE = {
  plain: 0,
  head: 1,
  week: 2,
  text: 3,
  wrap: 4,
  date: 5,
  grey: 6,
  greyDate: 7,
  greyTime: 8,
  title: 9,
  section: 10,
  note: 11,
  weekDate: 12,
} as const;

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PKG = "http://schemas.openxmlformats.org/package/2006";

const esc = (s: string) =>
  s
    .replace(/_(?=x[0-9A-Fa-f]{4}_)/g, "_x005F_")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const unesc = (s: string) => s.replace(/_x([0-9A-Fa-f]{4})_/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));

export const colName = (i: number): string => (i >= 26 ? colName(Math.floor(i / 26) - 1) : "") + String.fromCharCode(65 + (i % 26));
const colIndex = (ref: string) => [...ref.replace(/\d+/g, "")].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** Excel counts days from 30 Dec 1899. */
export const toSerial = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 864e5) + 25569;
};
export const fromSerial = (n: number) => new Date(Math.round((Math.floor(n) - 25569) * 864e5)).toISOString().slice(0, 10);

function styles() {
  const font = (size: number, color: string, bold = false) =>
    `<font>${bold ? "<b/>" : ""}<sz val="${size}"/><color rgb="FF${color}"/><name val="Arial"/><family val="2"/></font>`;
  const fill = (c: string) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/><bgColor indexed="64"/></patternFill></fill>`;
  const xf = (font: number, o: { fill?: number; border?: number; fmt?: number; wrap?: boolean; v?: string } = {}) =>
    `<xf numFmtId="${o.fmt ?? 0}" fontId="${font}" fillId="${o.fill ?? 0}" borderId="${o.border ?? 0}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="${o.v ?? "top"}"${o.wrap ? ' wrapText="1"' : ""}/></xf>`;
  const dxf = (fg: string, bg: string) => `<dxf><font><b/><color rgb="FF${fg}"/></font><fill><patternFill><bgColor rgb="FF${bg}"/></patternFill></fill></dxf>`;
  return `${XML}<styleSheet xmlns="${MAIN}"><numFmts count="3"><numFmt numFmtId="164" formatCode="d\\ mmm\\ yyyy"/><numFmt numFmtId="165" formatCode="d\\ mmm\\ yyyy\\ hh:mm"/><numFmt numFmtId="166" formatCode="yyyy\\-mm\\-dd"/></numFmts>
<fonts count="8">${font(10, "222222")}${font(10, "FFFFFF", true)}${font(12, "FFFFFF", true)}${font(9, "8C8C8C")}${font(18, "C8102E", true)}${font(12, "C8102E", true)}${font(11, "222222")}${font(9, "FFFFFF")}</fonts>
<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fill("222222")}${fill("C8102E")}</fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFD9D9D9"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="13">${xf(0)}${xf(1, { fill: 2, wrap: true, v: "center" })}${xf(2, { fill: 3, v: "center" })}${xf(0, { border: 1 })}${xf(0, { border: 1, wrap: true })}${xf(0, { border: 1, fmt: 164 })}${xf(3, { border: 1 })}${xf(3, { border: 1, fmt: 166 })}${xf(3, { border: 1, fmt: 165 })}${xf(4)}${xf(5)}${xf(6, { wrap: true })}${xf(7, { fill: 3, fmt: 166, v: "center" })}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
<dxfs count="4">${dxf("1F6E33", "DDF2DF")}${dxf("8E1720", "FBDDE0")}${dxf("1B4F8A", "DCEBFA")}${dxf("7A4B00", "FCEBD0")}</dxfs></styleSheet>`;
}

function sheetXml(s: Sheet, first: boolean) {
  const rows = s.rows
    .map((r, i) => {
      const cells = r.cells
        .map((c, j) => {
          if (!c) return "";
          const at = `r="${colName(j)}${i + 1}" s="${STYLE[c.s ?? "plain"]}"`;
          if (c.v === null || c.v === "") return `<c ${at}/>`;
          if (typeof c.v === "number") return `<c ${at}><v>${c.v}</v></c>`;
          return `<c ${at} t="inlineStr"><is><t xml:space="preserve">${esc(c.v)}</t></is></c>`;
        })
        .join("");
      return cells ? `<row r="${i + 1}"${r.height ? ` ht="${r.height}" customHeight="1"` : ""}>${cells}</row>` : "";
    })
    .join("");
  let priority = 0;
  const marks = (s.marks ?? [])
    .map((m) => {
      const test = m.texts.map((t) => `$${m.col}2="${t}"`).join(",");
      return `<conditionalFormatting sqref="${m.col}2:${m.col}5000"><cfRule type="expression" dxfId="${m.look}" priority="${++priority}"><formula>${esc(m.texts.length > 1 ? `OR(${test})` : test)}</formula></cfRule></conditionalFormatting>`;
    })
    .join("");
  const lists = Object.entries(s.lists ?? {})
    .map(
      ([col, v]) =>
        `<dataValidation type="list" allowBlank="1" showErrorMessage="1" errorTitle="Choose from the list" error="Pick one of the values in the list." sqref="${col}2:${col}5000"><formula1>${esc(`"${v.join(",")}"`)}</formula1></dataValidation>`,
    )
    .join("");
  return `${XML}<worksheet xmlns="${MAIN}"><sheetPr>${s.tab ? '<tabColor rgb="FFC8102E"/>' : ""}<pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0"${first ? ' showGridLines="0" tabSelected="1"' : ""}>${s.header ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' : ""}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${s.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${rows}</sheetData>${marks}${lists ? `<dataValidations count="${Object.keys(s.lists!).length}">${lists}</dataValidations>` : ""}<pageSetup orientation="landscape" fitToHeight="0"/></worksheet>`;
}

export async function writeWorkbook(sheets: Sheet[]): Promise<Buffer> {
  const zip = new JSZip();
  // without the folder entries JSZip adds by itself; Excel doesn't write them either
  const add = (path: string, text: string) => zip.file(path, text, { createFolders: false });
  add(
    "[Content_Types].xml",
    `${XML}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`,
  );
  add(
    "_rels/.rels",
    `${XML}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  );
  add(
    "xl/workbook.xml",
    `${XML}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><bookViews><workbookView/></bookViews><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
  );
  add(
    "xl/_rels/workbook.xml.rels",
    `${XML}<Relationships xmlns="${PKG}/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
  );
  add("xl/styles.xml", styles());
  sheets.forEach((s, i) => add(`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s, i === 0)));
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

const all = (el: Element | null | undefined, tag: string) => (el ? (Array.from(el.getElementsByTagNameNS("*", tag)) as Element[]) : []);
/** Text of a string item, without the reading aids Excel adds for some languages. */
const textOf = (el: Element) =>
  unesc(
    all(el, "t")
      .filter((t) => (t.parentNode as Element).localName !== "rPh")
      .map((t) => t.textContent ?? "")
      .join(""),
  );

export async function readWorkbook(buf: Buffer): Promise<{ name: string; rows: Cell[][] }[]> {
  const zip = await JSZip.loadAsync(buf);
  const part = async (path: string) => {
    const text = await zip.file(path)?.async("string");
    return text ? (new DOMParser().parseFromString(text, "text/xml").documentElement as Element | null) : null;
  };
  const book = await part("xl/workbook.xml");
  if (!book) throw new Error("This isn't an Excel workbook.");
  const targets = new Map(all(await part("xl/_rels/workbook.xml.rels"), "Relationship").map((r) => [r.getAttribute("Id"), r.getAttribute("Target") ?? ""]));
  const shared = all(await part("xl/sharedStrings.xml"), "si").map(textOf);

  const out: { name: string; rows: Cell[][] }[] = [];
  for (const s of all(book, "sheet")) {
    const target = targets.get(s.getAttributeNS(REL, "id") || s.getAttribute("r:id")) ?? "";
    const sheet = await part(target.startsWith("/") ? target.slice(1) : "xl/" + target);
    const rows: Cell[][] = [];
    for (const row of all(sheet, "row")) {
      const cells: Cell[] = [];
      for (const c of all(row, "c")) {
        const type = c.getAttribute("t");
        const v = all(c, "v")[0]?.textContent ?? "";
        const at = c.getAttribute("r");
        cells[at ? colIndex(at) : cells.length] =
          type === "inlineStr"
            ? textOf(c)
            : type === "s"
              ? (shared[Number(v)] ?? "")
              : type === "str" || type === "d"
                ? unesc(v)
                : type === "e" || v === ""
                  ? null
                  : Number(v);
      }
      rows[(Number(row.getAttribute("r")) || rows.length + 1) - 1] = Array.from(cells, (x) => x ?? null);
    }
    out.push({ name: s.getAttribute("name") ?? "", rows: Array.from(rows, (x) => x ?? []) });
  }
  return out;
}
