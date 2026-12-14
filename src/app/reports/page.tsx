import Shell from "@/components/Shell";
import Reports from "@/components/Reports";
import { loadTeamData, requireUser } from "@/lib/access";

export const dynamic = "force-dynamic";

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ person?: string; week?: string }> }) {
  const user = await requireUser();
  const { person, week } = await searchParams;
  const data = await loadTeamData(user, 104);
  return (
    <Shell user={user} active="reports">
      <Reports key={`${person}-${week}`} data={data} me={user.id} isAdmin={user.role === "admin"} initialPerson={person} initialWeek={week} />
    </Shell>
  );
}
