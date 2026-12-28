import { asc } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import Shell from "@/components/Shell";
import Admin from "@/components/Admin";
import { requireUser } from "@/lib/access";
import { aiConfigured } from "@/lib/ai";
import { demoMode, entraConfigured } from "@/auth";
import { resetDemo } from "@/lib/demo";
import { clearDemoChanges } from "@/lib/demo-changes";
import { getDb, schema, temporaryDb } from "@/db";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const user = await requireUser();
  if (user.role !== "admin") redirect("/");
  const db = await getDb();
  const depts = await db.select().from(schema.departments).orderBy(asc(schema.departments.name));
  const users = await db.select().from(schema.users).orderBy(asc(schema.users.name));
  const setup = {
    "Company sign-in (Microsoft Entra ID)": entraConfigured,
    "Postgres database": !!process.env.DATABASE_URL,
    "File storage (Vercel Blob)": !!process.env.BLOB_READ_WRITE_TOKEN,
    "AI reader (Claude or local Ollama)": aiConfigured(),
    "Reminder emails (Resend)": !!(process.env.RESEND_API_KEY && process.env.REMINDER_FROM),
    "Reminder schedule secret": !!process.env.CRON_SECRET,
  };
  return (
    <Shell user={user} active="admin">
      <Admin
        me={user.id}
        setup={setup}
        departments={depts.map((d) => ({ id: d.id, name: d.name, sections: d.sections, members: users.filter((u) => u.departmentId === d.id).length }))}
        users={users.map((u) => ({
          id: u.id,
          email: u.email,
          name: u.name,
          jobTitle: u.jobTitle,
          departmentId: u.departmentId,
          section: u.section,
          role: u.role,
          remind: u.remind,
          lastSeen: u.lastSeenAt ? new Date(u.lastSeenAt).toISOString() : null,
        }))}
      />
      {demoMode && (
        <section className="block">
          <details className="alt">
            <summary>Reset the demo</summary>
            <p className="mut">
              {temporaryDb
                ? "Deletes the changes you made in this browser and shows the sample team again."
                : "Deletes everything visitors saved or changed, and loads the sample team again with the latest five weeks."}
            </p>
            <form
              action={async () => {
                "use server";
                if ((await requireUser()).role !== "admin") return;
                await (temporaryDb ? clearDemoChanges() : resetDemo());
                revalidatePath("/", "layout");
              }}
            >
              <button type="submit">Delete changes and reset</button>
            </form>
          </details>
        </section>
      )}
    </Shell>
  );
}
