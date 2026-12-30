import { redirect } from "next/navigation";
import Shell from "@/components/Shell";
import Today from "@/components/Today";
import { canSeeToday, requireUser } from "@/lib/access";
import { loadToday } from "@/lib/today";

export const dynamic = "force-dynamic";

export default async function TodayPage() {
  const user = await requireUser();
  if (!canSeeToday(user)) redirect("/");
  return (
    <Shell user={user} active="today">
      <Today data={await loadToday()} />
    </Shell>
  );
}
