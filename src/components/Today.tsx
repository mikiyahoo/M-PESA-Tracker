import { NEED_TEXT, showNumber as value } from "@/lib/daily";
import { isChallenge, type Measure, type Today as Data, type TopThing } from "@/lib/today";
import { fmtDate, parseDate } from "@/lib/weeks";
import { Status, Tag } from "./ui";

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const waiting = (d: number | null) => (d === null ? "" : d === 0 ? "New today" : `Waiting ${plural(d, "day")}`);
const Meta = ({ t }: { t: TopThing }) => (
  <>
    {t.team}
    {t.due && `, due ${fmtDate(t.due)}`}
  </>
);

function Change({ m }: { m: Measure }) {
  if (m.now === null || m.before === null || value(m.now, m.unit) === value(m.before, m.unit)) return null;
  return (
    <>
      {m.now > m.before ? "Up" : "Down"} from {value(m.before, m.unit)}
    </>
  );
}

function Goal({ m }: { m: Measure }) {
  const pct = m.share === null ? 0 : Math.min(1, m.share);
  return (
    <span className="goal">
      <span>
        <b>{value(m.now, m.unit)}</b> of {value(m.target, m.unit)}
      </span>
      <i className={{ "On track": "good", "At risk": "fair", "Off track": "bad", "": "" }[m.health]} aria-hidden="true">
        <i style={{ width: pct * 100 + "%" }} />
      </i>
    </span>
  );
}

/** The first three lines; the rest opens on a click. */
function Few({ title, none, lines }: { title: string; none: string; lines: React.ReactNode[] }) {
  return (
    <div>
      <h4>{title}</h4>
      {lines.length ? <ul>{lines.slice(0, 3)}</ul> : <p className="mut">{none}</p>}
      {lines.length > 3 && (
        <details>
          <summary>{lines.length - 3} more</summary>
          <ul>{lines.slice(3)}</ul>
        </details>
      )}
    </div>
  );
}

export default function Today({ data }: { data: Data }) {
  const { top, numbers, teams } = data;
  // Things that ask nothing of the CEO go to the bottom, unless they made the top three
  const more = top.slice(3).filter(isChallenge);
  const notes = [
    ...data.notes,
    ...top
      .slice(3)
      .filter((t) => !isChallenge(t))
      .map((t) => ({ team: t.team, what: t.what, details: t.why, type: "Information", date: t.due })),
  ];
  const decisions = top.filter((t) => t.need === "Decision").length;
  const missing = teams.filter((t) => !t.reported);
  const date = parseDate(data.date)?.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return (
    <>
      <div className="head">
        <h1>{decisions ? `${plural(decisions, "decision")} ${decisions === 1 ? "needs" : "need"} you today` : "No decisions are waiting for you"}</h1>
        <p className="lead">
          {date}
          {data.sample && `. ${data.sample}`}
        </p>
      </div>
      {top.length > 0 && (
        <ol className="cards top3">
          {top.slice(0, 3).map((t) => (
            <li className="card" key={t.team + t.what}>
              <p className="tline">
                <Tag>{t.need}</Tag> <span>{waiting(t.days)}</span>
              </p>
              <h2>{t.what}</h2>
              <p>{t.why}</p>
              <p className="mut">
                <Meta t={t} />
              </p>
            </li>
          ))}
        </ol>
      )}
      {data.problem && <p className="banner warn">{data.problem}</p>}
      {more.length > 0 && (
        <section className="block">
          <h2>Also needs attention</h2>
          <div className="tlist">
            {more.map((t) => (
              <div key={t.team + t.what}>
                <Tag>{t.need}</Tag>
                <span>
                  <b>{t.what}</b>
                  <small>{t.why}</small>
                </span>
                <span className="mut">
                  <Meta t={t} />
                  {t.days !== null && <small>{waiting(t.days)}</small>}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
      {teams.length > 0 && (
        <section className="block">
          <h2>What is every team doing?</h2>
          <div className="work">
            {teams.map((t) => (
              <div key={t.team}>
                <h3>
                  {t.team}
                  {!t.reported && <small>{t.date ? `From ${fmtDate(t.date)}` : "No report yet"}</small>}
                </h3>
                <Few
                  title="Now"
                  none="Nothing reported"
                  lines={t.projects.map((p) => (
                    <li key={p.name}>
                      <b>{p.name}</b>
                      <Status k={p.status} />
                    </li>
                  ))}
                />
                <Few
                  title="Next"
                  none="Nothing reported"
                  lines={t.projects
                    .filter((p) => p.next)
                    .map((p) => (
                      <li key={p.name}>
                        <b>{p.next}</b>
                        <small>
                          {p.name}
                          {p.due && `, due ${fmtDate(p.due)}`}
                        </small>
                      </li>
                    ))}
                />
                <Few
                  title="Challenges and blockers"
                  none="None"
                  lines={t.challenges.map((c) => (
                    <li key={c.what}>
                      <b>{c.what}</b>
                      <small>
                        {c.kind && <Tag>{c.kind}</Tag>} {c.need !== "Information" && NEED_TEXT[c.need]}
                      </small>
                    </li>
                  ))}
                />
              </div>
            ))}
          </div>
        </section>
      )}
      {numbers.length > 0 && (
        <section className="health">
          <h2>Is the business healthy?</h2>
          <ul className="nums">
            {numbers.map((m) => (
              <li className="card" key={m.team + m.name}>
                <h3>{m.name}</h3>
                <b>{value(m.now, m.unit)}</b>
                <span>{m.health && <Tag>{m.health}</Tag>}</span>
                <small>
                  Target {value(m.target, m.unit)}
                  <br />
                  <Change m={m} />
                </small>
              </li>
            ))}
          </ul>
        </section>
      )}
      {teams.length > 0 && (
        <section className="block">
          <div className="bh">
            <h2>Is every team reaching its goal?</h2>
            <span className="n">{missing.length ? `${teams.length - missing.length} of ${teams.length} reported today` : "All teams reported today"}</span>
          </div>
          <div className="teams">
            {teams.map((t) => (
              <div key={t.team}>
                <span>
                  <b>{t.team}</b>
                  {!t.reported && <small className="late">No report today{t.date && `, last ${fmtDate(t.date)}`}</small>}
                </span>
                <span>
                  {t.goal?.name ?? "No goal yet"}
                  {t.stuck > 0 && <small className="late">{plural(t.stuck, "project")} blocked or missed</small>}
                </span>
                {t.goal ? <Goal m={t.goal} /> : <span />}
                <span>{t.goal?.health && <Tag>{t.goal.health}</Tag>}</span>
              </div>
            ))}
          </div>
        </section>
      )}
      {notes.length > 0 && (
        <section className="block">
          <h2>Good to know</h2>
          <div className="tlist">
            {notes.map((n) => (
              <div key={n.team + n.what}>
                {n.type ? <Tag>{n.type}</Tag> : <span />}
                <span>
                  <b>{n.what}</b>
                  <small>{n.details}</small>
                </span>
                <span className="mut">
                  {n.team}
                  {n.date && <small>{fmtDate(n.date)}</small>}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
