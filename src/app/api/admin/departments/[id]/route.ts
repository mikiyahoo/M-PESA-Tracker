import { and, eq, ne, sql } from "drizzle-orm";
import { apiError, apiUser, HttpError } from "@/lib/access";
import { audit } from "@/lib/users";
import { keepDemoTeam } from "@/lib/demo-changes";
import { getDb, schema } from "@/db";
import { DeptBody } from "@/lib/schemas";

export const runtime = "nodejs";

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await apiUser();
    if (user.role !== "admin") throw new HttpError(403, "Only admins can manage departments.");
    keepDemoTeam();
    const { id } = await ctx.params;
    const b = DeptBody.safeParse(await req.json());
    if (!b.success) throw new HttpError(400, "Give the department a name.");
    const db = await getDb();
    const [dup] = await db
      .select({ id: schema.departments.id })
      .from(schema.departments)
      .where(and(sql`lower(${schema.departments.name}) = lower(${b.data.name})`, ne(schema.departments.id, id)));
    if (dup) throw new HttpError(409, "A department with that name already exists.");
    try {
      await db
        .update(schema.departments)
        .set({ name: b.data.name, sections: [...new Set(b.data.sections)] })
        .where(eq(schema.departments.id, id));
    } catch {
      throw new HttpError(409, "A department with that name already exists.");
    }
    await audit(user.id, "department.update", b.data.name);
    return Response.json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await apiUser();
    if (user.role !== "admin") throw new HttpError(403, "Only admins can manage departments.");
    keepDemoTeam();
    const { id } = await ctx.params;
    const db = await getDb();
    const members = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.departmentId, id));
    if (members.length) throw new HttpError(409, `Move the ${members.length} people in this department first.`);
    await db.delete(schema.departments).where(eq(schema.departments.id, id));
    await audit(user.id, "department.delete", id);
    return Response.json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}
