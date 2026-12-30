import { asc, eq } from "drizzle-orm";
import Shell from "@/components/Shell";
import Submit from "@/components/Submit";
import { requireUser, toDTO } from "@/lib/access";
import { aiConfigured, aiLabel } from "@/lib/ai";
import { withDemoChanges } from "@/lib/demo-changes";
import { syncExcel } from "@/lib/excel";
import { getDb, schema } from "@/db";

export const dynamic = "force-dynamic";

export default async function SubmitPage({ searchParams }: { searchParams: Promise<{ edit?: string }> }) {
  const user = await requireUser();
  const { edit } = await searchParams;
  await syncExcel();
  const db = await getDb();
  const departments = await db
    .select({ id: schema.departments.id, name: schema.departments.name, sections: schema.departments.sections })
    .from(schema.departments)
    .orderBy(asc(schema.departments.name));
  const rows = await db.select().from(schema.reports).where(eq(schema.reports.userId, user.id));
  const mine = (await withDemoChanges(rows, [user.id])).map(toDTO);
  return (
    <Shell user={user} active="submit">
      <Submit
        key={edit || "new"}
        departments={departments}
        profile={{ name: user.name, jobTitle: user.jobTitle, departmentId: user.departmentId || "", section: user.section }}
        mine={mine}
        aiEnabled={aiConfigured()}
        aiName={aiLabel()}
        editWeek={edit}
      />
    </Shell>
  );
}
