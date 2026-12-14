import { redirect } from "next/navigation";
import Shell from "@/components/Shell";
import Overview from "@/components/Overview";
import { canSeeDashboard, loadTeamData, requireUser } from "@/lib/access";
import { aiConfigured, aiLabel } from "@/lib/ai";

export const dynamic = "force-dynamic";

export default async function Home() {
  const user = await requireUser();
  if (!canSeeDashboard(user)) redirect(user.departmentId ? "/reports" : "/submit");
  const data = await loadTeamData(user);
  return (
    <Shell user={user} active="overview">
      {user.role === "manager" && !user.departmentId && (
        <p className="banner warn">You have the Manager role but no department yet. Ask an admin to set your department.</p>
      )}
      <Overview data={data} aiEnabled={aiConfigured()} aiName={aiLabel()} defaultDept={user.role === "manager" ? user.departmentId || "" : ""} />
    </Shell>
  );
}
