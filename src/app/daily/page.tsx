import { redirect } from "next/navigation";
import Daily from "@/components/Daily";
import Shell from "@/components/Shell";
import { Kinds } from "@/components/Steps";
import { Icon } from "@/components/ui";
import { canReportDaily, canSeeToday, requireUser } from "@/lib/access";
import { withListDetails } from "@/lib/people";
import { loadDaily } from "@/lib/today";

export const dynamic = "force-dynamic";

export default async function DailyPage({ searchParams }: { searchParams: Promise<{ team?: string }> }) {
  const user = await withListDetails(await requireUser());
  if (!canReportDaily(user)) redirect("/submit");
  const { team } = await searchParams;
  const { teams, chosen, problem } = await loadDaily(user, team);
  return (
    <Shell user={user} active="submit">
      {chosen ? (
        <Daily key={chosen.team} userId={user.id} userName={user.name} from={chosen} many={teams.length > 1} ceo={canSeeToday(user)} />
      ) : (
        <>
          <div className="head wiz">
            <div>
              <Kinds now="daily" />
              <h1>Daily team report</h1>
              <p className="lead">{teams.length ? "Which team are you reporting for?" : problem}</p>
            </div>
          </div>
          {teams.length > 0 && (
            <div className="wizform">
              {problem && <p className="banner">{problem}</p>}
              <ul className="block pickteam">
                {teams.map((t) => (
                  <li key={t.team}>
                    <a href={`/daily?team=${encodeURIComponent(t.team)}`}>
                      <b>{t.team}</b>
                      <span className="mut">{t.reported ? "Sent today" : "Not sent today"}</span>
                      <Icon name={t.reported ? "check" : "arrow"} />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </Shell>
  );
}
