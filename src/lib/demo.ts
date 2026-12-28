import "server-only";
import { desc, eq, isNull, like, notInArray, notLike, or, sql } from "drizzle-orm";
import { DEMO_DOMAIN as DOMAIN, demoMode, devLoginEnabled } from "@/auth";
import { getDb, schema, type DB } from "@/db";
import type { Challenge, Role, StatusKey, WeekContent } from "./report";
import { addDays, lastWeek, parseDate, ymd } from "./weeks";

/** Demo accounts live on a developer's computer, or on a site that was made a public demo on purpose (DEMO_MODE). Never next to real reports. */
const localDemo = devLoginEnabled && !process.env.DATABASE_URL;
export const demoEnabled = localDemo || demoMode;

export const DEMO_VIEWS = [
  { email: "manager" + DOMAIN, role: "manager", name: "Manager", text: "The whole team's week, who is missing, and what needs help.", icon: "people" },
  { email: "employee" + DOMAIN, role: "employee", name: "Employee", text: "Your own reports, status changes and the submit form.", icon: "upload" },
  { email: "admin" + DOMAIN, role: "admin", name: "Admin", text: "Every department, plus people, roles and setup.", icon: "flag" },
] as const;

type Stage = StatusKey | null;
/** One status per week, oldest first; the text describes the newest week. */
type Project = {
  name: string;
  weeks: [Stage, Stage, Stage, Stage, Stage];
  now: string;
  items?: string[];
  metrics?: [string, string][];
  due?: number;
  high?: boolean;
  next?: string;
};
type Person = { email: string; name: string; job: string; dept: string; role: Role; missing?: boolean; projects: Project[]; asks?: Challenge[] };

const DESIGN = "UI/UX Design";
const MERCHANT = "M-PESA Merchant Payment";

const PEOPLE: Person[] = [
  {
    email: "manager" + DOMAIN,
    name: "Demo Manager",
    job: "Design Manager",
    dept: DESIGN,
    role: "manager",
    projects: [
      {
        name: "Design review process",
        weeks: ["in_progress", "in_progress", "in_review", "in_review", "completed"],
        now: "Weekly review with product and development agreed and running.",
      },
      {
        name: "Q1 design roadmap",
        weeks: [null, null, "in_progress", "in_progress", "in_review"],
        high: true,
        now: "Draft roadmap shared with department heads for comments.",
        due: 11,
        next: "Collect comments and agree the final list.",
      },
    ],
  },
  {
    email: "employee" + DOMAIN,
    name: "Demo Employee",
    job: "UI/UX Designer",
    dept: DESIGN,
    role: "employee",
    projects: [
      {
        name: "Bill payment redesign",
        weeks: ["in_progress", "in_progress", "in_review", "in_development", "testing"],
        high: true,
        now: "Screens built and in UAT with the support team.",
        items: ["Saved billers now appear first.", "The receipt can be shared as an image."],
        metrics: [
          ["UAT execution", "80%"],
          ["UAT pass", "92%"],
        ],
        due: 9,
        next: "Fix the UAT comments and prepare the go-live checklist.",
      },
      {
        name: "Onboarding illustrations",
        weeks: [null, "in_progress", "in_progress", "in_review", "delivered"],
        now: "Final set of twelve illustrations handed to development.",
      },
      {
        name: "Accessibility check",
        weeks: [null, null, null, "in_progress", "in_progress"],
        now: "Contrast and text size checked on 18 of 30 screens.",
        next: "Check the remaining 12 screens and list the fixes.",
      },
    ],
    asks: [{ title: "Test phones", detail: "Two small-screen Android phones are needed for the accessibility check.", kind: "support" }],
  },
  {
    email: "hana" + DOMAIN,
    name: "Hana (demo)",
    job: "Product Designer",
    dept: DESIGN,
    role: "employee",
    projects: [
      { name: "Savings goals", weeks: ["in_progress", "in_review", "in_development", "testing", "live"], now: "Live for all customers since Thursday." },
      {
        name: "Agent app home screen",
        weeks: [null, "in_progress", "in_progress", "in_progress", "missed"],
        now: "Review moved because the agent interviews ran late.",
        due: 4,
        next: "Finish the interviews and present the new home screen.",
      },
    ],
  },
  {
    email: "dawit" + DOMAIN,
    name: "Dawit (demo)",
    job: "UX Researcher",
    dept: DESIGN,
    role: "employee",
    missing: true,
    projects: [
      { name: "Customer interviews", weeks: ["in_progress", "in_progress", "completed", "in_progress", null], now: "" },
      { name: "Usability test report", weeks: [null, "in_progress", "in_progress", "in_review", null], now: "" },
    ],
  },
  {
    email: "selam" + DOMAIN,
    name: "Selam (demo)",
    job: "Product Manager",
    dept: MERCHANT,
    role: "employee",
    projects: [
      {
        name: "Merchant QR payments",
        weeks: ["in_development", "in_development", "testing", "testing", "live"],
        high: true,
        now: "Live with 40 pilot merchants; first week had no failed payments.",
        next: "Open the pilot to 200 merchants.",
      },
      {
        name: "Settlement report",
        weeks: ["in_progress", "in_progress", "in_development", "in_development", "blocked"],
        now: "Waiting for access to the settlement data.",
        due: 2,
        next: "Get access and finish the daily report.",
      },
    ],
    asks: [{ title: "Settlement data access", detail: "Access was requested two weeks ago and is blocking the report.", kind: "blocker" }],
  },
  {
    email: "yonas" + DOMAIN,
    name: "Yonas (demo)",
    job: "Test Engineer",
    dept: MERCHANT,
    role: "employee",
    projects: [
      {
        name: "Refund flow testing",
        weeks: [null, "testing", "testing", "testing", "testing"],
        high: true,
        now: "Second round of testing under way; six defects are open.",
        metrics: [
          ["Test execution", "74%"],
          ["Test pass", "63%"],
        ],
        due: 14,
        next: "Retest the six open defects.",
      },
      {
        name: "Automated checks",
        weeks: ["in_progress", "in_progress", "in_progress", "completed", "completed"],
        now: "Checks for the five main payment flows run every night.",
      },
    ],
    asks: [{ title: "Release date", detail: "The refund release may slip if the open defects are not fixed this week.", kind: "risk" }],
  },
];

const EARLIER: Record<StatusKey, string> = {
  in_progress: "Work under way; first version shared with the team.",
  in_review: "Sent for review; comments being collected.",
  in_development: "Handed over and being built.",
  testing: "In testing with the support team.",
  completed: "Finished as planned.",
  delivered: "Final files delivered.",
  live: "Live for customers.",
  missed: "Moved to next week.",
  blocked: "Waiting on another team.",
};

const isDemo = like(schema.users.email, "%" + DOMAIN);

export async function removeDemo() {
  if (!demoEnabled) return;
  const db = await getDb();
  await db.delete(schema.users).where(isDemo); // their reports go with them
}

type Tx = Parameters<Parameters<Awaited<ReturnType<typeof getDb>>["transaction"]>[0]>[0];

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");
export const demoReportId = (userId: string, week: string) => `demo-${slug(userId.split("@")[0])}-${week}`;

async function demoDepartments(tx: Tx) {
  const ids: Record<string, string> = {};
  for (const name of [DESIGN, MERCHANT]) {
    // Fixed ids, so pages keep working when the next click reaches another server copy.
    const id = "demo-" + slug(name);
    await tx.insert(schema.departments).values({ id, name }).onConflictDoNothing();
    const [d] = await tx
      .select()
      .from(schema.departments)
      .where(or(eq(schema.departments.name, name), eq(schema.departments.id, id)));
    ids[name] = d.id;
  }
  return ids;
}

/** A visitor may have changed roles as the demo admin; each demo button must still open the view it names. */
async function repairViews(tx: Tx) {
  for (const v of DEMO_VIEWS) await tx.update(schema.users).set({ role: v.role }).where(eq(schema.users.email, v.email));
  const [homeless] = await tx
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(sql`${isDemo} and ${isNull(schema.users.departmentId)} and ${schema.users.role} <> 'admin'`)
    .limit(1);
  if (!homeless) return;
  const depts = await demoDepartments(tx);
  for (const p of PEOPLE)
    await tx
      .update(schema.users)
      .set({ departmentId: depts[p.dept] })
      .where(sql`${schema.users.email} = ${p.email} and ${isNull(schema.users.departmentId)}`);
}

/** Demo admin button on a public demo: throws away what visitors changed and starts again with fresh weeks. */
export async function resetDemo() {
  if (!demoMode) return;
  const db = await getDb();
  await removeDemo();
  const used = db
    .select({ id: schema.users.departmentId })
    .from(schema.users)
    .where(sql`${schema.users.departmentId} is not null`);
  await db.delete(schema.departments).where(notInArray(schema.departments.id, used));
  await ensureDemo();
}

/** Creates the demo team once: five weeks of reports ending last week. */
export async function ensureDemo() {
  if (demoEnabled) await seedDemo(await getDb());
}

export async function seedDemo(db: DB) {
  const newest = parseDate(lastWeek())!;

  await db.transaction(async (tx) => {
    // Two visitors arriving together must not create the team twice.
    await tx.execute(sql`select pg_advisory_xact_lock(727002)`);
    if ((await tx.select({ id: schema.users.id }).from(schema.users).where(isDemo).limit(1)).length) {
      if (demoMode) await repairViews(tx);
      return;
    }
    const depts = await demoDepartments(tx);
    await tx.insert(schema.users).values({ id: "admin" + DOMAIN, email: "admin" + DOMAIN, name: "Demo Admin", jobTitle: "PMO", role: "admin", remind: "no" });
    for (const p of PEOPLE) {
      const userId = p.email; // fixed, so a reset keeps visitors signed in
      await tx
        .insert(schema.users)
        .values({ id: userId, email: p.email, name: p.name, jobTitle: p.job, departmentId: depts[p.dept], role: p.role, remind: "no" });
      for (let i = 0; i < 5; i++) {
        const last = i === 4;
        if (last && p.missing) continue;
        const monday = addDays(newest, (i - 4) * 7);
        const on = p.projects.filter((x) => x.weeks[i]);
        const ahead = p.projects.filter((x) => (last ? !!x.next : !!x.weeks[i + 1]));
        const content: WeekContent = {
          weekNo: "",
          accomplishments: on.map((x) => ({
            project: x.name,
            summary: last ? x.now : EARLIER[x.weeks[i]!],
            items: last ? (x.items ?? []) : [],
            status: x.weeks[i]!,
            metrics: last ? (x.metrics ?? []).map(([label, value]) => ({ label, value })) : [],
            targetDate: last && x.due ? ymd(addDays(newest, 7 + x.due)) : "",
            previousTarget: "",
            high: !!x.high,
          })),
          challenges: last ? (p.asks ?? []) : [],
          plan: ahead.map((x) => ({
            project: x.name,
            items: [last ? x.next! : "Move the work to its next step."],
            due: last && x.due ? ymd(addDays(newest, 7 + x.due)) : "",
            high: !!x.high,
          })),
          personal: "",
        };
        await tx.insert(schema.reports).values({
          id: demoReportId(userId, ymd(monday)),
          userId,
          week: ymd(monday),
          content,
          source: "demo data",
          submittedAt: addDays(monday, 7),
        });
      }
    }
  });
}

/** What the sign-in page lists on a developer's computer. */
export async function localAccounts() {
  if (!localDemo) return { hasDemo: false, others: [] };
  const db = await getDb();
  const demo = await db.select({ id: schema.users.id }).from(schema.users).where(isDemo).limit(1);
  const others = await db
    .select({ email: schema.users.email, name: schema.users.name, role: schema.users.role })
    .from(schema.users)
    .where(notLike(schema.users.email, "%" + DOMAIN))
    .orderBy(desc(schema.users.lastSeenAt))
    .limit(8);
  return { hasDemo: demo.length > 0, others };
}
