"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { followThrough, statusCounts } from "@/lib/analytics";
import { CHALLENGE_KIND, DONE, STATUS, STATUS_KEYS, type StatusKey, type TeamData } from "@/lib/report";
import { fmt, fmtDate, nextWeek, prevWeek, weekLabel } from "@/lib/weeks";
import Present, { pages, Rows, shortSlides, type Slide } from "./Present";
import { Card, KeyText, ProgressCard, Stack, Status, StatusPick, WeekStrip, plural, stripWeeks } from "./ui";

export default function Reports({
  data,
  me,
  isAdmin,
  initialPerson,
  initialWeek,
}: {
  data: TeamData;
  me: string;
  isAdmin: boolean;
  initialPerson?: string;
  initialWeek?: string;
}) {
  const router = useRouter();
  const withReports = data.people.filter((p) => data.reports.some((r) => r.userId === p.id));
  const [personId, setPersonId] = useState(initialPerson);
  const [week, setWeek] = useState(initialWeek);
  const [changed, setChanged] = useState<Record<string, StatusKey>>({});
  const [note, setNote] = useState<{ text: string; err?: boolean }>({ text: "" });
  const [del, setDel] = useState<{ armed: boolean; msg: string }>({ armed: false, msg: "" });

  if (!withReports.length)
    return (
      <div className="empty">
        <h1>No reports yet</h1>
        <p className="mut">Submitted updates appear here, one for each person and week.</p>
        <Link className="btn pri" href="/submit">
          Submit your weekly update
        </Link>
      </div>
    );

  const person = withReports.find((p) => p.id === personId) ?? withReports.find((p) => p.id === me) ?? withReports[0];
  const mine = data.reports.filter((r) => r.userId === person.id).sort((a, b) => b.week.localeCompare(a.week));
  const saved = mine.find((x) => x.week === week) ?? mine[0];
  // Status changes show at once, before the server has confirmed them.
  const r = { ...saved, accomplishments: saved.accomplishments.map((a, i) => ({ ...a, status: changed[`${saved.id}|${i}`] ?? a.status })) };
  const k = r.week;
  const prev = mine.find((x) => x.week === prevWeek(k)) ?? null;
  const f = followThrough(prev, r);
  const own = person.id === me;
  const c = statusCounts(r);
  const nextMon = nextWeek(k);
  const sup = r.challenges.filter((x) => x.kind !== "risk");
  const fud = r.challenges.filter((x) => x.kind === "risk");
  const grouped = new Map<string, typeof withReports>();
  withReports.forEach((p) => grouped.set(p.department, [...(grouped.get(p.department) ?? []), p]));
  const choose = (p?: string, w?: string) => {
    setPersonId(p);
    setWeek(w);
    setDel({ armed: false, msg: "" });
    setNote({ text: "" });
    const q = new URLSearchParams();
    if (p) q.set("person", p);
    if (w) q.set("week", w);
    window.history.replaceState(null, "", "/reports?" + q);
  };

  async function changeStatus(i: number, status: StatusKey) {
    const key = `${r.id}|${i}`;
    const before = r.accomplishments[i];
    setChanged((c) => ({ ...c, [key]: status }));
    setNote({ text: "Saving…" });
    try {
      const res = await fetch(`/api/reports/${r.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ index: i, project: before.project, status }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error);
      setNote({ text: `Saved. ${before.project} is now “${STATUS[status][0]}”.` });
      router.refresh();
    } catch (e) {
      setChanged((c) => ({ ...c, [key]: before.status }));
      setNote({ text: (e as Error).message || "Could not save the status. Try again.", err: true });
    }
  }

  async function remove() {
    if (!del.armed) return setDel({ armed: true, msg: "" });
    setDel({ armed: true, msg: "Deleting…" });
    const res = await fetch(`/api/reports/${r.id}`, { method: "DELETE" });
    if (res.ok) {
      setDel({ armed: false, msg: "" });
      setWeek(undefined);
      router.refresh();
    } else setDel({ armed: false, msg: (await res.json()).error || "Could not delete." });
  }

  const strip = stripWeeks(
    mine.map((x) => x.week),
    k,
  );
  const done = c.live + c.completed + c.delivered;
  const missed = c.missed + c.blocked;

  // The personal note is left out on purpose: it is for the manager, not for a shared screen.
  const lines = (list: typeof r.accomplishments) => list.map((a) => ({ title: a.project, text: a.summary || a.items[0], status: a.status }));
  const planLines = r.plan.map((p) => ({ title: p.project, text: p.items.join(" "), tag: p.due && `Due ${fmtDate(p.due)}` }));
  const askLines = r.challenges.map((x) => ({
    title: x.title || x.detail,
    text: x.title ? x.detail : "",
    tag: CHALLENGE_KIND[x.kind],
    icon: "alert" as const,
  }));
  const short = shortSlides([
    { title: "Completed", icon: "check", sub: weekLabel(k), lines: lines(r.accomplishments.filter((a) => DONE.has(a.status))) },
    { title: "In progress", icon: "clock", sub: weekLabel(k), lines: lines(r.accomplishments.filter((a) => !DONE.has(a.status))) },
    { title: "Next week", icon: "arrow", sub: weekLabel(nextMon), lines: planLines },
    { title: "Support and risks", icon: "alert", lines: askLines },
  ]);
  const full: Slide[] = [
    {
      title: person.name,
      cover: true,
      body: (
        <>
          <p>Weekly update, {weekLabel(k)}</p>
          <p>{[person.jobTitle, person.department].filter(Boolean).join(", ")}</p>
        </>
      ),
    },
    ...pages(
      "The week at a glance",
      r.accomplishments,
      9,
      (part) => (
        <>
          <Stack counts={c} />
          <Rows lines={part.map((a) => ({ title: a.project, status: a.status }))} />
        </>
      ),
      <p>
        {done} of {plural(r.accomplishments.length, "item")} done
      </p>,
    ),
    ...r.accomplishments.map((a) => ({
      title: a.project,
      sub: <Status k={a.status} />,
      body: (
        <div>
          {a.summary && (
            <p>
              <KeyText>{a.summary}</KeyText>
            </p>
          )}
          {a.items.length > 0 && (
            <ul className="bul">
              {a.items.map((x, j) => (
                <li key={j}>
                  <KeyText>{x}</KeyText>
                </li>
              ))}
            </ul>
          )}
          {(a.metrics.length > 0 || a.targetDate) && (
            <div className="facts">
              {a.metrics.map((m, j) => (
                <span key={j}>
                  {m.label} <b>{m.value}</b>
                </span>
              ))}
              {a.targetDate && (
                <span>
                  Target <b>{fmtDate(a.targetDate)}</b>
                </span>
              )}
            </div>
          )}
        </div>
      ),
    })),
    ...pages("Next week", planLines, 7, (part) => <Rows lines={part} />, <p>{weekLabel(nextMon)}</p>),
    ...pages("Support and risks", askLines, 6, (part) => <Rows lines={part} />),
  ];

  return (
    <>
      <div className="head">
        <div>
          <h1>{person.name}</h1>
          <p className="lead">{[person.jobTitle, person.department, person.section].filter(Boolean).join(", ")}</p>
        </div>
        <div className="filters">
          {withReports.length > 1 && (
            <label className="f">
              Person
              <select value={person.id} onChange={(e) => choose(e.target.value, k)}>
                {[...grouped.keys()].sort().map((g) => (
                  <optgroup key={g} label={g || "No department"}>
                    {grouped
                      .get(g)!
                      .sort((a, b) => a.name.localeCompare(b.name))
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            </label>
          )}
          {mine.some((x) => !strip.includes(x.week)) && (
            <label className="f">
              Other weeks
              <select value={k} onChange={(e) => choose(person.id, e.target.value)}>
                {mine.map((x) => (
                  <option key={x.week} value={x.week}>
                    {weekLabel(x.week)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Present short={short} full={full} label={`${person.name}, ${weekLabel(k)}`} />
        </div>
      </div>

      <div className="cards c4">
        <ProgressCard counts={c} />
        <Card value={missed} label="Missed or blocked" icon="alert" warn={missed > 0} />
        <Card value={r.challenges.length} label="Support asks and risks" icon="chat" warn={r.challenges.length > 0} />
        <Card value={r.plan.length} label="Priorities this week" icon="flag" />
      </div>

      <WeekStrip
        picked={k}
        onPick={(w) => choose(person.id, w)}
        weeks={strip.map((w) => {
          const x = mine.find((m) => m.week === w);
          return {
            week: w,
            total: x?.accomplishments.length ?? 0,
            done: x?.accomplishments.filter((a) => DONE.has(a.status)).length ?? 0,
            note: x ? x.weekNo || "Submitted" : "No report",
            off: !x,
          };
        })}
      />

      <div className="split">
        <div className="main">
          <section className="block">
            <div className="bh">
              <h2>1. Last week update</h2>
              <span className="n">{weekLabel(k)}</span>
            </div>
            {note.text && (
              <p className={note.err ? "err" : "note"} aria-live="polite" style={{ margin: "0 0 10px" }}>
                {note.text}
              </p>
            )}
            {r.accomplishments.length ? (
              <ul className="lines">
                {r.accomplishments.map((a, i) => (
                  <li key={i} className={"upd" + (a.status === "missed" || a.status === "blocked" ? " miss" : "")}>
                    <span className="no">1.{i + 1}</span>
                    <div>
                      <div className="uh">
                        <h3>
                          {a.project}
                          {a.high && <span className="hi">High priority</span>}
                        </h3>
                        {own ? <StatusPick k={a.status} label={a.project} onPick={(v) => changeStatus(i, v)} /> : <Status k={a.status} />}
                      </div>
                      {a.summary && (
                        <p>
                          <KeyText>{a.summary}</KeyText>
                        </p>
                      )}
                      {a.items.length > 0 && (
                        <ul>
                          {a.items.map((x, j) => (
                            <li key={j}>
                              <KeyText>{x}</KeyText>
                            </li>
                          ))}
                        </ul>
                      )}
                      {(a.metrics.length > 0 || a.targetDate) && (
                        <div className="meta">
                          {a.metrics.map((m, j) => (
                            <span key={j}>
                              {m.label} <b>{m.value}</b>
                            </span>
                          ))}
                          {a.targetDate && (
                            <span>
                              Target <b>{fmtDate(a.targetDate)}</b>
                              {a.previousTarget ? ` (moved from ${a.previousTarget})` : ""}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mut">Nothing listed.</p>
            )}
          </section>

          <section className="block">
            <div className="bh">
              <h2>2. This week&apos;s priorities</h2>
              <span className="n">{weekLabel(nextMon)}</span>
            </div>
            {r.plan.length ? (
              <ul className="lines">
                {r.plan.map((p, i) => (
                  <li key={i} className="plan">
                    <span className="no">{i + 1}</span>
                    <h3>
                      {p.project}
                      {p.high && <span className="hi">High priority</span>}
                    </h3>
                    <div>
                      {p.items.length > 1 ? (
                        <ul>
                          {p.items.map((x, j) => (
                            <li key={j}>
                              <KeyText>{x}</KeyText>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <KeyText>{p.items[0] || ""}</KeyText>
                      )}
                      {p.due && <span className="due">Due {fmtDate(p.due)}</span>}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mut">No priorities listed.</p>
            )}
          </section>

          <Notes title="Support and escalations" list={sup} />
          <Notes title="Fears, uncertainties, doubts" list={fud} />
          {r.personal && (
            <section className="block">
              <h2>Personal</h2>
              <p>{r.personal}</p>
            </section>
          )}
        </div>

        <aside className="side">
          <div className="acts">
            {own && (
              <Link className="btn" href={`/submit?edit=${k}`}>
                Edit this week
              </Link>
            )}
            <a className="btn" href={`/api/export?person=${person.id}&week=${k}`}>
              Download this week (Word)
            </a>
            {mine.length > 1 && (
              <a className="btn" href={`/api/export?person=${person.id}`}>
                Download all {mine.length} weeks
              </a>
            )}
            {r.hasFile && (
              <a className="btn" href={`/api/reports/${r.id}/file`}>
                Download the original file
              </a>
            )}
          </div>

          {f && (
            <section className="block">
              <h2>
                {f.done} of {f.total} priorities followed up
              </h2>
              <p className="note">Priorities from the week before, matched by project name.</p>
              <ul className="lines">
                {f.res.map((x, i) => (
                  <li key={i} className="person">
                    <span>{x.project}</span>
                    <span className={x.miss ? "late" : "mut"}>{x.hit ? "Reported" : x.miss ? "Missed" : "Not mentioned"}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div>
            <p className="note" style={{ overflowWrap: "anywhere" }}>
              Submitted {fmt(new Date(r.submittedAt))}
              {r.source ? ` from ${r.source}` : ""}
            </p>
            {(own || isAdmin) && (
              <button className="text del" style={{ marginLeft: -8 }} onClick={remove}>
                {del.armed ? "Click again to delete" : "Delete this week"}
              </button>
            )}
            {del.msg && <p className="note">{del.msg}</p>}
          </div>
        </aside>
      </div>
    </>
  );
}

function Notes({ title, list }: { title: string; list: { title: string; detail: string }[] }) {
  return (
    <section className={"block" + (list.length ? " alert" : "")}>
      <div className="bh">
        <h2>{title}</h2>
      </div>
      {list.length ? (
        <ul className="lines">
          {list.map((x, i) => (
            <li key={i} style={{ padding: "12px 0" }}>
              {x.title && <h3>{x.title}</h3>}
              {x.detail && (
                <p className="mut">
                  <KeyText>{x.detail}</KeyText>
                </p>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mut">None.</p>
      )}
    </section>
  );
}
