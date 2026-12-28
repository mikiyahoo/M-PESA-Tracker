import { eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, apiUser, HttpError } from "@/lib/access";
import { ROLES } from "@/lib/report";
import { audit } from "@/lib/users";
import { keepDemoTeam } from "@/lib/demo-changes";
import { getDb, schema } from "@/db";

export const runtime = "nodejs";

const Body = z.object({
  role: z.enum(ROLES).optional(),
  departmentId: z.string().nullable().optional(),
  section: z.string().max(120).optional(),
  remind: z.enum(["yes", "no"]).optional(),
});

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const user = await apiUser();
    if (user.role !== "admin") throw new HttpError(403, "Only admins can change people's access.");
    keepDemoTeam();
    const { id } = await ctx.params;
    const b = Body.safeParse(await req.json());
    if (!b.success) throw new HttpError(400, "Invalid change.");
    if (id === user.id && b.data.role && b.data.role !== "admin") throw new HttpError(400, "You can't remove your own admin access.");
    const db = await getDb();
    await db.update(schema.users).set(b.data).where(eq(schema.users.id, id));
    await audit(user.id, "user.update", `${id} ${JSON.stringify(b.data)}`);
    return Response.json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}
