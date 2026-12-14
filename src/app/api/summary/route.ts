import { z } from "zod";
import { apiError, apiUser, canSeeDashboard, HttpError, loadTeamData } from "@/lib/access";
import { aiConfigured, AiError, summarizeTeam } from "@/lib/ai";
import { weekLabel } from "@/lib/weeks";

export const runtime = "nodejs";
export const maxDuration = 120;

const Body = z.object({
  week: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  departmentId: z.string().optional().default(""),
  section: z.string().optional().default(""),
});

/** A short AI-written brief of the team's week, from the updates the viewer can see. */
export async function POST(req: Request) {
  try {
    const user = await apiUser();
    if (!canSeeDashboard(user)) throw new HttpError(403, "Only managers can see team summaries.");
    if (!aiConfigured()) throw new HttpError(503, "No AI reader is set up on this server yet, so the summary is unavailable.");
    const b = Body.safeParse(await req.json());
    if (!b.success) throw new HttpError(400, "Pick a week.");
    const { week, departmentId, section } = b.data;
    const data = await loadTeamData(user);
    const people = data.people.filter((p) => (!departmentId || p.departmentId === departmentId) && (!section || p.section === section));
    const updates = people.flatMap((p) => {
      const r = data.reports.find((x) => x.userId === p.id && x.week === week);
      return r
        ? [{ person: p.name, jobTitle: p.jobTitle, department: p.department, section: p.section, lastWeek: r.accomplishments, support: r.challenges, priorities: r.plan }]
        : [];
    });
    if (!updates.length) throw new HttpError(400, "No updates for this week yet.");
    const text = await summarizeTeam(weekLabel(week), updates);
    return Response.json({ text, missing: people.length - updates.length });
  } catch (e) {
    if (e instanceof AiError) return Response.json({ error: e.message }, { status: e.code === "rate_limited" ? 429 : 502 });
    return apiError(e);
  }
}
