import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { apiError, apiUser, HttpError } from "@/lib/access";
import { STATUS_KEYS, type StatusKey } from "@/lib/report";
import { audit } from "@/lib/users";
import { findDemoReport, saveDemoChanges } from "@/lib/demo-changes";
import { syncExcel } from "@/lib/excel";
import { getDb, schema, temporaryDb } from "@/db";

export const runtime = "nodejs";

const StatusBody = z.object({
  index: z.number().int().min(0).max(500),
  project: z.string(),
  status: z.enum(STATUS_KEYS as [StatusKey, ...StatusKey[]]),
});

/** Owners can change one item's status without resubmitting the week. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await apiUser();
    const { id } = await ctx.params;
    const parsed = StatusBody.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new HttpError(400, "Choose a status from the list.");
    const { index, project, status } = parsed.data;
    if (temporaryDb) {
      const r = await findDemoReport(id);
      if (!r) throw new HttpError(404, "That report no longer exists.");
      if (r.userId !== user.id) throw new HttpError(403, "You can only change your own reports.");
      if (r.content.accomplishments[index]?.project !== project)
        throw new HttpError(409, "This report changed since you opened it. Reload the page and try again.");
      const accomplishments = r.content.accomplishments.map((a, i) => (i === index ? { ...a, status } : a));
      await saveDemoChanges([{ ...r, content: { ...r.content, accomplishments } }]);
      return Response.json({ ok: true });
    }
    const db = await getDb();
    const [r] = await db.select({ userId: schema.reports.userId, week: schema.reports.week }).from(schema.reports).where(eq(schema.reports.id, id));
    if (!r) throw new HttpError(404, "That report no longer exists.");
    if (r.userId !== user.id) throw new HttpError(403, "You can only change your own reports.");
    // One statement, so two quick changes can't overwrite each other. The project name must still match that line.
    const done = await db
      .update(schema.reports)
      .set({ content: sql`jsonb_set(${schema.reports.content}, ${`{accomplishments,${index},status}`}::text[], to_jsonb(${status}::text))` })
      .where(and(eq(schema.reports.id, id), sql`${schema.reports.content} -> 'accomplishments' -> ${index}::int ->> 'project' = ${project}`))
      .returning({ id: schema.reports.id });
    if (!done.length) throw new HttpError(409, "This report changed since you opened it. Reload the page and try again.");
    await audit(user.id, "status", `${r.userId}/${r.week}/${index}/${status}`);
    void syncExcel(); // the report is already saved; the Excel file follows
    return Response.json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}

/** Owners can delete their own week; admins can delete any. */
export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await apiUser();
    const { id } = await ctx.params;
    if (temporaryDb) {
      const r = await findDemoReport(id);
      if (!r) throw new HttpError(404, "That report no longer exists.");
      if (r.userId !== user.id && user.role !== "admin") throw new HttpError(403, "You can only delete your own reports.");
      await saveDemoChanges([{ ...r, content: null }]);
      return Response.json({ ok: true });
    }
    const db = await getDb();
    const [r] = await db.select().from(schema.reports).where(eq(schema.reports.id, id));
    if (!r) throw new HttpError(404, "That report no longer exists.");
    if (r.userId !== user.id && user.role !== "admin") throw new HttpError(403, "You can only delete your own reports.");
    await db.delete(schema.reports).where(eq(schema.reports.id, id));
    await audit(user.id, "delete", `${r.userId}/${r.week}`);
    void syncExcel(); // the report is already saved; the Excel file follows
    return Response.json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}
