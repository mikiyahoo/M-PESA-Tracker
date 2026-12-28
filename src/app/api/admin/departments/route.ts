import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { DeptBody } from "@/lib/schemas";
import { apiError, apiUser, HttpError } from "@/lib/access";
import { audit } from "@/lib/users";
import { keepDemoTeam } from "@/lib/demo-changes";
import { getDb, schema } from "@/db";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const user = await apiUser();
    if (user.role !== "admin") throw new HttpError(403, "Only admins can manage departments.");
    keepDemoTeam();
    const b = DeptBody.safeParse(await req.json());
    if (!b.success) throw new HttpError(400, "Give the department a name.");
    const db = await getDb();
    const [dup] = await db
      .select({ id: schema.departments.id })
      .from(schema.departments)
      .where(sql`lower(${schema.departments.name}) = lower(${b.data.name})`);
    if (dup) throw new HttpError(409, "A department with that name already exists.");
    const id = randomUUID();
    const inserted = await db
      .insert(schema.departments)
      .values({ id, name: b.data.name, sections: [...new Set(b.data.sections)] })
      .onConflictDoNothing()
      .returning({ id: schema.departments.id });
    if (!inserted.length) throw new HttpError(409, "A department with that name already exists.");
    await audit(user.id, "department.create", b.data.name);
    return Response.json({ id });
  } catch (e) {
    return apiError(e);
  }
}
