import { eq } from "drizzle-orm";
import { apiError, apiUser, HttpError } from "@/lib/access";
import { audit } from "@/lib/users";
import { getDb, schema } from "@/db";

export const runtime = "nodejs";

/** Owners can delete their own week; admins can delete any. */
export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await apiUser();
    const { id } = await ctx.params;
    const db = await getDb();
    const [r] = await db.select().from(schema.reports).where(eq(schema.reports.id, id));
    if (!r) throw new HttpError(404, "That report no longer exists.");
    if (r.userId !== user.id && user.role !== "admin") throw new HttpError(403, "You can only delete your own reports.");
    await db.delete(schema.reports).where(eq(schema.reports.id, id));
    await audit(user.id, "delete", `${r.userId}/${r.week}`);
    return Response.json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}
