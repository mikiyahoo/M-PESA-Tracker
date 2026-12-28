import { randomUUID } from "node:crypto";
import { demoMode } from "@/auth";
import { apiError, apiUser, HttpError } from "@/lib/access";
import { aiConfigured, AiError, aiProvider, extractWithAI, type ExtractInput } from "@/lib/ai";
import { pdfToText } from "@/lib/pdf-text";
import { htmlToText, readLocally } from "@/lib/local-reader";
import { saveFile } from "@/lib/storage";
import { getDb, schema } from "@/db";
import { audit } from "@/lib/users";

export const runtime = "nodejs";
export const maxDuration = 300;

// Vercel limits a function request body to 4.5 MB.
const MAX_BYTES = 4_400_000;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;

export async function POST(req: Request) {
  try {
    const user = await apiUser();
    const form = await req.formData();
    const file = form.get("file");
    const pasted = String(form.get("text") || "").trim();
    const useAi = aiConfigured();

    let input: ExtractInput;
    let source: string;
    let uploadId: string | null = null;

    if (file instanceof File && file.size) {
      if (file.size > MAX_BYTES) throw new HttpError(413, "That file is over 4.4 MB. Save it smaller, or paste the text instead.");
      const buf = Buffer.from(await file.arrayBuffer());
      const name = file.name.toLowerCase();
      source = file.name;
      if (name.endsWith(".docx")) {
        const mammoth = await import("mammoth");
        const value = await mammoth
          .convertToHtml({ buffer: buf })
          .then((r) => r.value)
          .catch(() => {
            throw new HttpError(422, "That Word file couldn't be opened. Save it again as .docx (not .doc), or paste the text.");
          });
        input = { kind: "text", text: htmlToText(value) };
      } else if (name.endsWith(".pdf") || file.type === "application/pdf") {
        input = { kind: "pdf", data: buf };
      } else if ((IMAGE_TYPES as readonly string[]).includes(file.type)) {
        input = { kind: "image", data: buf, mediaType: file.type as (typeof IMAGE_TYPES)[number] };
      } else if (/\.(txt|md)$/.test(name) || file.type.startsWith("text/")) {
        input = { kind: "text", text: buf.toString("utf8") };
      } else {
        throw new HttpError(415, "Upload a Word (.docx), PDF, text file or a photo (JPG, PNG, WebP).");
      }
      if (!useAi && input.kind === "pdf") {
        const text = await pdfToText(input.data).catch(() => {
          throw new HttpError(422, "That PDF couldn't be opened. Check the file, or paste the text.");
        });
        if (text.replace(/\s/g, "").length < 40)
          throw new HttpError(
            422,
            "This PDF is a scan with no text in it. Scans and photos need the AI reader, which isn't set up yet. Upload the Word file instead.",
          );
        input = { kind: "text", text };
      }
      if (!useAi && input.kind === "image")
        throw new HttpError(422, "Photos need the AI reader, which isn't set up on this server yet. Upload the Word file or PDF, or paste the text.");

      // A public demo reads the file but keeps no copy of it.
      if (!demoMode) {
        const db = await getDb();
        uploadId = randomUUID();
        const storageKey = await saveFile(`uploads/${user.id}/${uploadId}-${file.name}`, buf, file.type || "application/octet-stream");
        await db.insert(schema.uploads).values({
          id: uploadId,
          userId: user.id,
          storageKey,
          filename: file.name,
          contentType: file.type || "application/octet-stream",
          size: String(file.size),
        });
      }
    } else if (pasted) {
      input = { kind: "text", text: pasted.slice(0, 200_000) };
      source = "Pasted text";
    } else {
      throw new HttpError(400, "Choose a file or paste your update.");
    }

    const result = useAi ? await extractWithAI(input) : readLocally((input as { kind: "text"; text: string }).text);

    const items = result.weeks.reduce((n, w) => n + w.accomplishments.length + w.plan.length, 0);
    if (!result.weeks.length || !items)
      throw new HttpError(
        422,
        useAi
          ? "No weekly update was found in that file."
          : "The built-in reader found nothing in the team format. Check the file, or fill in the form by hand.",
      );

    await audit(user.id, "extract", `${source} → ${result.weeks.length} week(s) via ${aiProvider() ?? "builtin"}`);
    return Response.json({ result, uploadId, source, reader: aiProvider() ?? "builtin" });
  } catch (e) {
    if (e instanceof AiError) return Response.json({ error: e.message }, { status: e.code === "rate_limited" ? 429 : e.code === "unreadable" ? 422 : 502 });
    return apiError(e);
  }
}
