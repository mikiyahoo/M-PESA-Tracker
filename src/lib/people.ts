import "server-only";
import { randomUUID } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { getDb, schema, temporaryDb } from "@/db";
import type { CurrentUser } from "./access";
import { syncExcel } from "./excel";
import { audit } from "./users";
import { readWorkbook } from "./xlsx";

/**
 * Names, job titles and departments come from an Excel list (sheet "People"), so nobody types them in a report.
 * The app only reads it, and finds a person by the email they sign in with. Roles are never taken from it.
 */
const FILE = temporaryDb ? "" : (process.env.PEOPLE_FILE ?? "").trim();
type Row = { name: string; jobTitle: string; department: string };
let last: { key: string; people: Map<string, Row> } | null = null;

async function readPeople() {
  const { mtimeMs, size } = await stat(FILE);
  const key = `${mtimeMs}|${size}`;
  if (last?.key === key) return last.people;
  const rows = (await readWorkbook(await readFile(FILE))).find((s) => s.name.toLowerCase() === "people")?.rows ?? [];
  const cell = (r: (typeof rows)[number], i: number) => (i < 0 ? "" : String(r[i] ?? "").trim());
  const head = rows.findIndex((r) => r.some((_, i) => cell(r, i).toLowerCase() === "work email"));
  if (head < 0) throw new Error('No column "Work email" on a sheet named "People".');
  const col = (name: string) => rows[head].findIndex((_, i) => cell(rows[head], i).toLowerCase() === name);
  const [name, email, job, dept] = ["name", "work email", "job title", "department"].map(col);
  const people = new Map(
    rows
      .slice(head + 1)
      .filter((r) => cell(r, email))
      .map((r) => [
        cell(r, email).toLowerCase(),
        { name: cell(r, name).slice(0, 120), jobTitle: cell(r, job).slice(0, 120), department: cell(r, dept).slice(0, 120) },
      ]),
  );
  last = { key, people };
  return people;
}

/** The person with their details from the list, which are also saved for the dashboards. An empty cell changes nothing. */
export async function withListDetails(user: CurrentUser): Promise<CurrentUser> {
  if (!FILE) return user;
  let row: Row | undefined;
  try {
    row = (await readPeople()).get(user.email.toLowerCase());
  } catch (e) {
    console.error("People list could not be read:", (e as Error).message);
    row = last?.people.get(user.email.toLowerCase()); // the last good version while Excel or OneDrive holds the file
  }
  if (!row) return user;

  const db = await getDb();
  const next = { ...user, name: row.name || user.name, jobTitle: row.jobTitle || user.jobTitle };
  if (row.department && row.department.toLowerCase() !== user.department.toLowerCase()) {
    const wanted = row.department;
    const find = async () => (await db.select().from(schema.departments)).find((d) => d.name.toLowerCase() === wanted.toLowerCase());
    let dept = await find();
    if (!dept) {
      await db.insert(schema.departments).values({ id: randomUUID(), name: wanted }).onConflictDoNothing();
      dept = (await find())!;
    }
    Object.assign(next, { departmentId: dept.id, department: dept.name, section: "" });
  }
  const { name, jobTitle, departmentId, section } = next;
  if (name !== user.name || jobTitle !== user.jobTitle || departmentId !== user.departmentId) {
    await db.update(schema.users).set({ name, jobTitle, departmentId, section }).where(eq(schema.users.id, user.id));
    await audit(user.id, "user.fromList", `${name}, ${jobTitle}, ${next.department}`);
    void syncExcel(); // its People sheet shows these details too
  }
  return next;
}
