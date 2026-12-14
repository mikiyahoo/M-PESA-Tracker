import { apiError, apiUser, canSeeDashboard, HttpError, loadTeamData } from "@/lib/access";
import { personDoc, teamDoc } from "@/lib/word";

export const runtime = "nodejs";

/**
 * Word downloads in the team format.
 *   ?person=<id>[&week=YYYY-MM-DD]   one person (one week, or every visible week)
 *   ?week=YYYY-MM-DD[&dept=<id>]     a team's week (managers and admins)
 */
export async function GET(req: Request) {
  try {
    const user = await apiUser();
    const q = new URL(req.url).searchParams;
    const week = q.get("week");
    const personId = q.get("person");
    const data = await loadTeamData(user, 104);
    const safe = (s: string) => s.replace(/[^\w\- ]+/g, "").trim() || "report";

    let buf: Buffer;
    let filename: string;
    if (personId) {
      const person = data.people.find((p) => p.id === personId);
      if (!person) throw new HttpError(404, "Not found.");
      const reports = data.reports
        .filter((r) => r.userId === person.id && (!week || r.week === week))
        .sort((a, b) => b.week.localeCompare(a.week));
      if (!reports.length) throw new HttpError(404, "No reports to export.");
      buf = await personDoc(person, reports);
      filename = `Weekly Status Update - ${safe(person.name)}${week ? " - " + week : ""}.docx`;
    } else if (week) {
      if (!canSeeDashboard(user)) throw new HttpError(403, "Only managers can export a team.");
      const dept = q.get("dept");
      if (dept && !data.departments.some((d) => d.id === dept)) throw new HttpError(404, "That department isn't one you can see.");
      const people = data.people.filter((p) => !dept || p.departmentId === dept).sort((a, b) => a.name.localeCompare(b.name));
      const deptName = dept ? data.departments.find((d) => d.id === dept)?.name || "Team" : user.role === "admin" ? "All departments" : user.department;
      const entries = people.map((person) => ({ person, report: data.reports.find((r) => r.userId === person.id && r.week === week) ?? null }));
      buf = await teamDoc(`Team weekly status – ${deptName}`, week, entries);
      filename = `Team weekly status - ${safe(deptName)} - ${week}.docx`;
    } else {
      throw new HttpError(400, "Say which person or week to export.");
    }
    return new Response(new Uint8Array(buf), {
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
        "cache-control": "private, no-store",
      },
    });
  } catch (e) {
    return apiError(e);
  }
}
