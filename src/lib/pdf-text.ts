import "server-only";

/** Text of a PDF, one line per printed line (pages separated by a blank line). Empty for scanned PDFs. */
export async function pdfToText(data: Buffer, maxPages = 30): Promise<string> {
  const { extractTextItems, getDocumentProxy } = await import("unpdf");
  const doc = await getDocumentProxy(new Uint8Array(data));
  const { items } = await extractTextItems(doc, { pages: Array.from({ length: Math.min(doc.numPages, maxPages) }, (_, i) => i + 1) } as never);
  return items
    .map((page) => {
      const rows: { y: number; parts: { x: number; s: string }[] }[] = [];
      for (const it of page) {
        if (!it.str.trim()) continue;
        const row = rows.find((r) => Math.abs(r.y - it.y) <= Math.max(2, it.fontSize * 0.3));
        if (row) row.parts.push({ x: it.x, s: it.str });
        else rows.push({ y: it.y, parts: [{ x: it.x, s: it.str }] });
      }
      return rows
        .sort((a, b) => b.y - a.y)
        .map((r) =>
          r.parts
            .sort((a, b) => a.x - b.x)
            .map((p) => p.s)
            .join(" ")
            .replace(/\s+/g, " ")
            .trim(),
        )
        .join("\n");
    })
    .join("\n\n")
    .trim();
}
