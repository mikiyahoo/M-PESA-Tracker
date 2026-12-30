import { randomUUID } from "node:crypto";
import { z } from "zod";
import { apiError, apiUser, HttpError } from "@/lib/access";
import { cleanDaily, DailySchema } from "@/lib/daily";
import { saveDemoDaily } from "@/lib/demo-changes";
import { loadDaily } from "@/lib/today";
import { audit } from "@/lib/users";
import { today } from "@/lib/weeks";
import { getDb, schema, temporaryDb } from "@/db";

export const runtime = "nodejs";

/** Saves a team's report for today (replaces today's earlier one). */
export async function POST(req: Request) {
  try {
    const user = await apiUser();
    const body = z.object({ team: z.string(), content: DailySchema }).safeParse(await req.json());
    if (!body.success) throw new HttpError(400, "Some details are missing or too long. Check each step, then submit again.");
    // Only teams this person may report for
    const { teams } = await loadDaily(user);
    const team = teams.find((t) => t.team === body.data.team)?.team;
    if (!team) throw new HttpError(403, "You can't send the report of this team.");
    const content = cleanDaily(body.data.content);
    if (content.numbers.length && content.numbers[0].now === null) throw new HttpError(400, "Add today's number for your main goal.");

    const day = today();
    if (temporaryDb) await saveDemoDaily({ team, day, by: user.name || user.email, content });
    else {
      const set = { userId: user.id, content, submittedAt: new Date() };
      const db = await getDb();
      await db
        .insert(schema.dailyReports)
        .values({ id: randomUUID(), team, day, ...set })
        .onConflictDoUpdate({ target: [schema.dailyReports.team, schema.dailyReports.day], set });
      await audit(user.id, "daily.save", `${team} ${day}`);
    }
    return Response.json({ saved: day });
  } catch (e) {
    return apiError(e);
  }
}
