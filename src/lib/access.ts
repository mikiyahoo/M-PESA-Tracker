import "server-only";
import { and, eq, gte, inArray } from "drizzle-orm";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { getDb, schema } from "@/db";
import { withDemoChanges } from "./demo-changes";
import { syncExcel } from "./excel";
import { HttpError } from "./http-error";
import { normalizeWeek, type PersonDTO, type ReportDTO, type Role, type TeamData } from "./report";
import { addDays, monday, ymd } from "./weeks";

export type CurrentUser = {
  id: string;
  email: string;
  name: string;
  jobTitle: string;
  departmentId: string | null;
  department: string;
  section: string;
  role: Role;
};

export async function getCurrentUser(): Promise<CurrentUser | null> {
  const session = await auth();
  const uid = (session as { uid?: string } | null)?.uid;
  if (!uid) return null;
  const db = await getDb();
  const [row] = await db
    .select({ u: schema.users, d: schema.departments })
    .from(schema.users)
    .leftJoin(schema.departments, eq(schema.users.departmentId, schema.departments.id))
    .where(eq(schema.users.id, uid));
  if (!row) return null;
  const { u, d } = row;
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    jobTitle: u.jobTitle,
    departmentId: u.departmentId,
    department: d?.name || "",
    section: u.section,
    role: u.role,
  };
}

/** For pages: signed-in user or a redirect to sign-in. */
export async function requireUser(): Promise<CurrentUser> {
  const u = await getCurrentUser();
  if (!u) redirect("/signin");
  return u;
}

export { HttpError };

/** For API routes. */
export async function apiUser(): Promise<CurrentUser> {
  const u = await getCurrentUser();
  if (!u) throw new HttpError(401, "Sign in first.");
  return u;
}

export function apiError(e: unknown) {
  if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
  console.error(e);
  return Response.json({ error: "Something went wrong on the server." }, { status: 500 });
}

/**
 * Who can see whose reports:
 *  admin   – everyone
 *  manager – everyone in their own department
 *  employee – only themselves
 */
export function canView(viewer: CurrentUser, target: { id: string; departmentId: string | null }) {
  if (viewer.id === target.id || viewer.role === "admin") return true;
  return viewer.role === "manager" && !!viewer.departmentId && viewer.departmentId === target.departmentId;
}

/** The CEO's page shows every team, revenue included, so department managers don't get it. */
export const canSeeToday = (u: CurrentUser) => u.role === "admin";

/** Team leads and admins send the daily report. Which teams: see `dailyTeams` in lib/today.ts. */
export const canReportDaily = (u: CurrentUser) => u.role === "admin" || u.role === "manager";

export const canSeeDashboard = (u: CurrentUser) => u.role === "admin" || u.role === "manager";

/** People and reports the viewer may see, for the last `weeks` weeks. */
export async function loadTeamData(viewer: CurrentUser, weeks = 26): Promise<TeamData> {
  void syncExcel(); // tries again if the last save could not reach the file; the page does not wait for it
  const db = await getDb();
  const depts = await db.select({ id: schema.departments.id, name: schema.departments.name }).from(schema.departments);
  const deptName = new Map(depts.map((d) => [d.id, d.name]));

  let userRows: (typeof schema.users.$inferSelect)[];
  if (viewer.role === "admin") userRows = await db.select().from(schema.users);
  else if (viewer.role === "manager" && viewer.departmentId)
    userRows = await db.select().from(schema.users).where(eq(schema.users.departmentId, viewer.departmentId));
  else userRows = await db.select().from(schema.users).where(eq(schema.users.id, viewer.id));

  const people: PersonDTO[] = userRows.map((u) => ({
    id: u.id,
    name: u.name || u.email,
    email: u.email,
    jobTitle: u.jobTitle,
    department: (u.departmentId && deptName.get(u.departmentId)) || "No department",
    departmentId: u.departmentId,
    section: u.section,
    role: u.role,
  }));
  const ids = people.map((p) => p.id);
  const since = ymd(addDays(monday(new Date()), -7 * weeks));
  const rows = ids.length
    ? await db
        .select()
        .from(schema.reports)
        .where(and(inArray(schema.reports.userId, ids), gte(schema.reports.week, since)))
    : [];
  const reports: ReportDTO[] = (await withDemoChanges(rows, ids, since)).map(toDTO);
  const visibleDepts = viewer.role === "admin" ? depts : depts.filter((d) => people.some((p) => p.departmentId === d.id));
  return { people, reports, departments: visibleDepts.sort((a, b) => a.name.localeCompare(b.name)) };
}

export function toDTO(r: typeof schema.reports.$inferSelect): ReportDTO {
  return {
    ...normalizeWeek(r.content),
    id: r.id,
    userId: r.userId,
    week: String(r.week).slice(0, 10),
    source: r.source,
    submittedAt: new Date(r.submittedAt).toISOString(),
    hasFile: !!r.uploadId,
  };
}
