import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { apiError, apiUser, HttpError, loadTeamData } from "@/lib/access";
import { cleanWeek, SaveRequestSchema } from "@/lib/report";
import { audit } from "@/lib/users";
import { weekOf } from "@/lib/weeks";
import { saveDemoChanges } from "@/lib/demo-changes";
import { syncExcel } from "@/lib/excel";
import { getDb, schema, temporaryDb } from "@/db";

export const runtime = "nodejs";

/** Everything the signed-in user may see. */
export async function GET() {
  try {
    const user = await apiUser();
    return Response.json(await loadTeamData(user));
  } catch (e) {
    return apiError(e);
  }
}

/** Save one or more weeks of the signed-in user's own updates (replaces the same week). */
export async function POST(req: Request) {
  try {
    const user = await apiUser();
    const parsed = SaveRequestSchema.safeParse(await req.json());
    if (!parsed.success) {
      // Say which field, in plain words, not the validator's message
      const path = parsed.error.issues[0]?.path.filter((p) => typeof p === "string") ?? [];
      const field =
        path.at(-1) === "week"
          ? "a week date"
          : path.length
            ? `"${String(path.at(-1))
                .replace(/([A-Z])/g, " $1")
                .toLowerCase()}"`
            : "the form";
      throw new HttpError(400, `Some details are missing or invalid: check ${field}.`);
    }
    const { profile, weeks, uploadId } = parsed.data;
    const db = await getDb();

    const [dept] = await db.select().from(schema.departments).where(eq(schema.departments.id, profile.departmentId));
    if (!dept) throw new HttpError(400, "Choose your department from the list.");
    if (profile.section && dept.sections.length && !dept.sections.includes(profile.section))
      throw new HttpError(400, "Choose a section from the list for your department.");

    const keys = weeks.map((w) => weekOf(w.week));
    if (keys.some((k) => !k)) throw new HttpError(400, "A week date is invalid.");
    if (new Set(keys).size !== keys.length) throw new HttpError(400, "Two weeks are set to the same date. Change one of them.");
    if (weeks.every((w) => !w.accomplishments.length && !w.plan.length)) throw new HttpError(400, "Add at least one update item or priority.");

    let upload: string | null = null;
    if (uploadId) {
      const [u] = await db
        .select({ id: schema.uploads.id })
        .from(schema.uploads)
        .where(and(eq(schema.uploads.id, uploadId), eq(schema.uploads.userId, user.id)));
      upload = u?.id ?? null;
    }

    if (temporaryDb) {
      const same = profile.name.trim() === user.name && profile.jobTitle.trim() === user.jobTitle && dept.id === user.departmentId;
      if (!same || profile.section.trim() !== user.section)
        throw new HttpError(400, "This demo has no database, so your name, job title and department can't be changed. Put them back, then save.");
      await saveDemoChanges(weeks.map((w, i) => ({ userId: user.id, week: keys[i]!, source: w.source, submittedAt: new Date(), content: w })));
      return Response.json({ saved: keys });
    }

    await db
      .update(schema.users)
      .set({
        name: profile.name.trim() || user.name,
        jobTitle: profile.jobTitle.trim(),
        departmentId: dept.id,
        section: profile.section.trim(),
      })
      .where(eq(schema.users.id, user.id));

    const now = new Date();
    for (let i = 0; i < weeks.length; i++) {
      const w = weeks[i];
      const content = cleanWeek(w);
      await db
        .insert(schema.reports)
        .values({ id: randomUUID(), userId: user.id, week: keys[i]!, content, source: w.source, uploadId: upload, submittedAt: now })
        .onConflictDoUpdate({
          target: [schema.reports.userId, schema.reports.week],
          // an edit without a new file keeps the original file link
          set: { content, source: w.source, uploadId: upload ?? sql`${schema.reports.uploadId}`, submittedAt: now },
        });
    }
    await audit(user.id, "save", keys.join(","));
    void syncExcel(); // the report is already saved; the Excel file follows
    return Response.json({ saved: keys });
  } catch (e) {
    return apiError(e);
  }
}
