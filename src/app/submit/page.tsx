import { eq } from "drizzle-orm";
import Shell from "@/components/Shell";
import Submit from "@/components/Submit";
import { canReportDaily, requireUser, toDTO } from "@/lib/access";
import { aiConfigured, aiLabel } from "@/lib/ai";
import { withDemoChanges } from "@/lib/demo-changes";
import { withListDetails } from "@/lib/people";
import { getDb, schema } from "@/db";

export const dynamic = "force-dynamic";

export default async function SubmitPage({ searchParams }: { searchParams: Promise<{ edit?: string }> }) {
  const user = await withListDetails(await requireUser());
  const { edit } = await searchParams;
  const db = await getDb();
  const rows = await db.select().from(schema.reports).where(eq(schema.reports.userId, user.id));
  const mine = (await withDemoChanges(rows, [user.id])).map(toDTO);
  return (
    <Shell user={user} active="submit">
      <Submit
        key={edit || "new"}
        userId={user.id}
        me={{ name: user.name, jobTitle: user.jobTitle, department: user.department, section: user.section }}
        both={canReportDaily(user)}
        mine={mine}
        aiEnabled={aiConfigured()}
        aiName={aiLabel()}
        editWeek={edit}
      />
    </Shell>
  );
}
