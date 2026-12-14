import { eq } from "drizzle-orm";
import { apiError, apiUser, canView, HttpError } from "@/lib/access";
import { readStoredFile } from "@/lib/storage";
import { getDb, schema } from "@/db";

export const runtime = "nodejs";

/** Download the original file a report was read from. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await apiUser();
    const { id } = await ctx.params;
    const db = await getDb();
    const [row] = await db
      .select({ r: schema.reports, u: schema.users, f: schema.uploads })
      .from(schema.reports)
      .innerJoin(schema.users, eq(schema.reports.userId, schema.users.id))
      .leftJoin(schema.uploads, eq(schema.reports.uploadId, schema.uploads.id))
      .where(eq(schema.reports.id, id));
    if (!row || !canView(user, row.u)) throw new HttpError(404, "Not found.");
    if (!row.f) throw new HttpError(404, "This report has no uploaded file.");
    const data = await readStoredFile(row.f.storageKey);
    if (!data) throw new HttpError(404, "The file is no longer stored.");
    return new Response(new Uint8Array(data), {
      headers: {
        "content-type": row.f.contentType,
        "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(row.f.filename)}`,
        "cache-control": "private, no-store",
      },
    });
  } catch (e) {
    return apiError(e);
  }
}
