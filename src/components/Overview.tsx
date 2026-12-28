"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { followThrough, pct, priorities, statusCounts } from "@/lib/analytics";
import { CHALLENGE_KIND, DONE, type PersonDTO, type ReportDTO, type TeamData } from "@/lib/report";
import { addDays, fmtDate, nextWeek, parseDate, prevWeek, today, weekLabel, ymd } from "@/lib/weeks";
import Present, { pages, Rows, shortSlides, type Slide } from "./Present";
import { PriorityMap, sortTeam, TeamBoard, TeamCircles } from "./Team";
import { Card, KeyText, Lines, ProgressCard, Stack, Status, WeekStrip, plural, stripWeeks } from "./ui";

export default function Overview({ data, aiEnabled, aiName, defaultDept }: { data: TeamData; aiEnabled: boolean; aiName: string; defaultDept: string }) {
  const [dept, setDept] = useState(defaultDept);
  const [section, setSection] = useState("");
  const [week, setWeek] = useState<string | null>(null);
  const [digest, setDigest] = useState<{ text: string; status: string }>({ text: "", status: "" });

  const repMap = useMemo(() => {
    const m = new Map<string, ReportDTO>();
    data.reports.forEach((r) => m.set(r.userId + "|" + r.week, r));
    return m;
  }, [data.reports]);
  const repFor = (p: PersonDTO, k: string) => repMap.get(p.id + "|" + k) ?? null;

  // Everyone in a department is expected to report; people with no department are left out.
  const all = data.people.filter((p) => p.departmentId);
  const depts = data.departments.filter((d) => all.some((p) => p.departmentId === d.id));
  const deptOk = !dept || depts.some((d) => d.id === dept) ? dept : "";
  const sects = [
    ...new Set(
      all
        .filter((p) => !deptOk || p.departmentId === deptOk)
        .map((p) => p.section)
        .filter(Boolean),
    ),
  ].sort();
  const sectOk = sects.includes(section) ? section : "";
  const scope = all.filter((p) => (!deptOk || p.departmentId === deptOk) && (!sectOk || p.section === sectOk));
  // Every week anyone visible reported, so a filter can still show who hasn't submitted that week
  const weeks = [...new Set(data.reports.map((r) => r.week))].sort();

  const k = week ?? weeks[weeks.length - 1];
  const strip = k ? stripWeeks(weeks, k) : [];
  const pickWeek = (w: string) => (setWeek(w), setDigest({ text: "", status: "" }));

  if (!all.length)
    return (
      <div className="empty">
        <h1>No one in your team yet</h1>
        <p className="mut">People appear here once they sign in and choose their department, or an admin assigns them one.</p>
      </div>
    );
  if (!k)
    return (
      <div className="empty">
        <h1>No reports yet</h1>
        <p className="mut">When your team submits weekly updates, their progress, priorities, missed targets and support needs show up here.</p>
        <Link className="btn pri" href="/submit">
          Submit a report
        </Link>
      </div>
    );

  const prevK = prevWeek(k);
  const subs = scope.map((p) => ({ p, r: repFor(p, k), prev: repFor(p, prevK) }));
  const inn = subs.filter((s) => s.r) as { p: PersonDTO; r: ReportDTO; prev: ReportDTO | null }[];
  const acc = inn.flatMap((s) => s.r.accomplishments.map((a) => ({ ...a, who: s.p.name, id: s.p.id })));
  const tot = statusCounts({ accomplishments: acc });
  const done = tot.live + tot.completed + tot.delivered;
  const missed = acc.filter((a) => a.status === "missed" || a.status === "blocked");
  const chal = inn.flatMap((s) => s.r.challenges.filter((c) => c.title || c.detail).map((c) => ({ ...c, who: s.p.name, id: s.p.id })));
  const plans = inn.flatMap((s) => s.r.plan.map((x) => ({ ...x, who: s.p.name, id: s.p.id })));
  const finished = acc.filter((a) => DONE.has(a.status));
  const moving = acc.filter((a) => !DONE.has(a.status) && a.status !== "missed" && a.status !== "blocked");
  const tdata = strip.map((w) => {
    const rs = scope.map((p) => repFor(p, w)).filter(Boolean) as ReportDTO[];
    const a = rs.flatMap((r) => r.accomplishments);
    return { week: w, total: a.length, done: a.filter((x) => DONE.has(x.status)).length, note: `${rs.length} of ${scope.length} in` };
  });
  const tests = acc.filter((a) => a.metrics.some((m) => pct(m.value) !== null));
  const seen = new Set<string>();
  const dlist = [
    ...acc.filter((a) => a.targetDate).map((a) => ({ d: a.targetDate, what: a.project, who: a.who, prev: a.previousTarget, st: a.status, plan: false })),
    ...inn.flatMap((s) => s.r.plan.filter((p) => p.due).map((p) => ({ d: p.due, what: p.project, who: s.p.name, prev: "", st: undefined, plan: true }))),
  ]
    .filter((x) => parseDate(x.d))
    .sort((a, b) => (a.d < b.d ? -1 : 1))
    .filter((x) => (seen.has(x.d + x.what) ? false : (seen.add(x.d + x.what), true)))
    .slice(0, 10);
  const ft = subs.map((s) => ({ s, f: followThrough(s.prev, s.r) })).filter((x) => x.f);
  const groups = new Map<string, typeof subs>();
  subs.forEach((s) => groups.set(s.p.department, [...(groups.get(s.p.department) ?? []), s]));
  const link = (id: string) => `/reports?person=${id}&week=${k}`;
  const deptName = depts.find((d) => d.id === deptOk)?.name;

  async function writeSummary() {
    setDigest({ text: "", status: "Writing…" });
    try {
      const r = await fetch("/api/summary", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ week: k, departmentId: deptOk, section: sectOk }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setDigest({ text: j.text, status: j.missing ? `${plural(j.missing, "person")} hasn't submitted, so they aren't included.` : "" });
    } catch (e) {
      setDigest({ text: "", status: (e as Error).message || "Could not write the summary." });
    }
  }
  const exportUrl = `/api/export?week=${k}${deptOk ? "&dept=" + deptOk : ""}`;

  const alerts = [
    ...missed.map((a) => (
      <Row key="" href={link(a.id)} title={a.project} text={a.summary} who={a.who}>
        <Status k={a.status} />
      </Row>
    )),
    ...chal.map((c) => (
      <Row key="" href={link(c.id)} title={c.title || c.detail} text={c.title ? c.detail : ""} who={c.who}>
        {CHALLENGE_KIND[c.kind]}
      </Row>
    )),
  ];
  const lines = (list: typeof acc) => list.map((a) => ({ title: a.project, text: a.summary || a.items[0], status: a.status, tag: a.who }));
  const planLines = plans.map((x) => ({
    title: x.project,
    text: x.items.join(" "),
    tag: (
      <>
        {x.due && <b>Due {fmtDate(x.due)}</b>}
        {x.who}
      </>
    ),
  }));
  const askLines = [
    ...lines(missed),
    ...chal.map((c) => ({
      title: c.title || c.detail,
      text: c.title ? c.detail : "",
      icon: "alert" as const,
      tag: (
        <>
          <b>{CHALLENGE_KIND[c.kind]}</b>
          {c.who}
        </>
      ),
    })),
  ];
  const team = sortTeam(subs);
  // An older week is judged by the dates of its own time, not by today's.
  const until = ymd(addDays(parseDate(k)!, 13));
  const urgent = priorities(
    inn.map((s) => ({ id: s.p.id, who: s.p.name, r: s.r })),
    today() < until ? today() : until,
  );
  const teamSlides = pages("Team progress", team, 8, (part) => <TeamCircles people={part} />, <p>{weekLabel(k)}</p>).map((s) => ({
    ...s,
    group: { name: "Team progress", count: team.length, icon: "people" as const },
  }));
  // Two items a lane is what fits on one slide
  const perLane = new Map<string, number>();
  const urgentParts: (typeof urgent)[] = [];
  for (const x of urgent) {
    const n = perLane.get(x.lane) ?? 0;
    perLane.set(x.lane, n + 1);
    (urgentParts[Math.floor(n / 2)] ??= []).push(x);
  }
  const urgentSlides = pages("High priority", urgentParts, 1, ([part]) => <PriorityMap items={part} all={urgent} />, <p>{weekLabel(k)}</p>).map((s) => ({
    ...s,
    group: { name: "High priority", count: urgent.length, icon: "flag" as const },
  }));
  const short = [
    ...teamSlides,
    ...urgentSlides,
    ...shortSlides([
      { title: "Completed", icon: "check", sub: weekLabel(k), lines: lines(finished) },
      { title: "In progress", icon: "clock", sub: weekLabel(k), lines: lines(moving) },
      { title: "Support and risks", icon: "chat", sub: weekLabel(k), lines: askLines.slice(missed.length) },
      { title: "Next week", icon: "arrow", sub: weekLabel(nextWeek(k)), lines: planLines },
    ]),
  ];
  const full: Slide[] = [
    {
      title: weekLabel(k),
      cover: true,
      body: (
        <>
          <p>{[deptName ?? "All departments", sectOk].filter(Boolean).join(", ")}</p>
          <p>
            {inn.length} of {plural(scope.length, "update")} submitted
          </p>
        </>
      ),
    },
    ...teamSlides,
    ...urgentSlides,
    ...pages("Needs attention", askLines, 6, (part) => <Rows lines={part} />),
    ...inn.flatMap((x) =>
      pages(
        x.p.name,
        x.r.accomplishments,
        6,
        (part) => <Rows lines={part.map((a) => ({ title: a.project, text: a.summary, status: a.status }))} />,
        <p>{x.p.jobTitle}</p>,
      ),
    ),
    ...pages("Next week", planLines, 7, (part) => <Rows lines={part} />, <p>{weekLabel(nextWeek(k))}</p>),
  ];
  const work = (list: typeof acc) =>
    list.map((a) => (
      <Row key="" href={link(a.id)} title={a.project} text={a.summary} who={a.who}>
        <Status k={a.status} />
      </Row>
    ));

  return (
    <>
      <div className="head">
        <div>
          <h1>{weekLabel(k)}</h1>
          <p className="lead">{[deptName ?? (depts.length > 1 ? "All departments" : depts[0]?.name), sectOk].filter(Boolean).join(", ")}</p>
        </div>
        <div className="filters">
          {depts.length > 1 && (
            <label className="f">
              Department
              <select value={deptOk} onChange={(e) => (setDept(e.target.value), setSection(""), setDigest({ text: "", status: "" }))}>
                <option value="">All departments</option>
                {depts.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {sects.length > 0 && (
            <label className="f">
              Section
              <select value={sectOk} onChange={(e) => (setSection(e.target.value), setDigest({ text: "", status: "" }))}>
                <option value="">All sections</option>
                {sects.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
          )}
          {(weeks[0] < strip[0] || weeks[weeks.length - 1] > strip[strip.length - 1]) && (
            <label className="f">
              Other weeks
              <select value={k} onChange={(e) => pickWeek(e.target.value)}>
                {[...new Set([...weeks, k])]
                  .sort()
                  .reverse()
                  .map((w) => (
                    <option key={w} value={w}>
                      {weekLabel(w)}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {inn.length > 0 && <Present short={short} full={full} label={`${deptName ?? "All departments"}, ${weekLabel(k)}`} />}
        </div>
      </div>

      <div className="cards c5">
        <ProgressCard counts={tot} />
        <Card value={`${inn.length}/${scope.length}`} label="Updates submitted" icon="people" />
        <Card value={missed.length} label="Missed or blocked" icon="alert" warn={missed.length > 0} />
        <Card value={chal.length} label="Support asks and risks" icon="chat" warn={chal.length > 0} />
        <Card value={plans.length} label="Priorities this week" icon="flag" />
      </div>

      <WeekStrip weeks={tdata} picked={k} onPick={pickWeek} />

      {inn.length > 0 && (
        <section className="block big">
          <div className="bh">
            <h2>Team progress</h2>
            <span className="n">
              {inn.length} of {scope.length} submitted
            </span>
          </div>
          <TeamBoard people={team} link={link} />
        </section>
      )}
      {urgent.length > 0 && (
        <section className="block big">
          <div className="bh">
            <h2>High priority</h2>
            <span className="n">{urgent.length}</span>
          </div>
          <p className="note">Marked high priority, blocked, late, or due within 7 days. The circle shows who holds it.</p>
          <PriorityMap items={urgent} link={link} />
        </section>
      )}

      {(digest.text || digest.status) && (
        <div className="digest" aria-live="polite">
          <h2>Team summary</h2>
          {digest.text && <div>{digest.text}</div>}
          {digest.status && <p className="note">{digest.status}</p>}
          {digest.text && <p className="note">Written by {aiName} from the updates shown here. Check it before you share it.</p>}
        </div>
      )}

      <div className="split">
        <div className="main">
          {!inn.length && (
            <div className="empty">
              <h2>No updates for this week</h2>
              <p className="mut">Nobody shown here has submitted. Pick another week above, or remind the people listed as not submitted.</p>
            </div>
          )}
          {inn.length > 0 && (
            <>
              {alerts.length > 0 ? (
                <Block title="Needs attention" n={alerts.length} alert>
                  <Lines items={alerts} first={8} />
                </Block>
              ) : (
                <p className="mut">No missed targets, support asks or risks this week.</p>
              )}
              {finished.length > 0 && (
                <Block title="Done" n={finished.length}>
                  <Lines items={work(finished)} first={8} />
                </Block>
              )}
              {moving.length > 0 && (
                <Block title="In motion" n={moving.length}>
                  <Lines items={work(moving)} first={8} />
                </Block>
              )}
              {plans.length > 0 && (
                <Block title={`Priorities for ${weekLabel(nextWeek(k))}`} n={plans.length}>
                  <Lines
                    first={8}
                    items={plans.map((x) => (
                      <Row key="" href={link(x.id)} title={x.project} text={x.items.join(" ")} who={x.who}>
                        {x.due ? `Due ${fmtDate(x.due)}` : ""}
                      </Row>
                    ))}
                  />
                </Block>
              )}
            </>
          )}
        </div>

        <aside className="side">
          <div className="acts">
            <button onClick={writeSummary} disabled={!aiEnabled || !inn.length || digest.status === "Writing…"}>
              {digest.status === "Writing…" ? "Writing the summary…" : "Write a team summary"}
            </button>
            <a className="btn" href={exportUrl}>
              Download the week (Word)
            </a>
            {!aiEnabled && <p className="note">Summaries need an AI reader, which isn&apos;t set up on this server yet.</p>}
          </div>

          <Block title="Who has submitted">
            <div>
              {[...groups.keys()].sort().map((g) => (
                <div key={g}>
                  {groups.size > 1 && <p className="group">{g}</p>}
                  <ul className="lines">
                    {groups
                      .get(g)!
                      .slice()
                      .sort((a, b) => Number(!!a.r) - Number(!!b.r) || a.p.name.localeCompare(b.p.name))
                      .map((s) => (
                        <li key={s.p.id}>
                          {s.r ? (
                            <Link className="person" href={link(s.p.id)}>
                              <b>{s.p.name}</b>
                              <span>{plural(s.r.accomplishments.length, "item")}</span>
                              <small>{[s.p.jobTitle, s.p.section].filter(Boolean).join(", ")}</small>
                              <Stack counts={statusCounts(s.r)} />
                            </Link>
                          ) : (
                            <div className="person">
                              <b>{s.p.name}</b>
                              <span className="late">Not submitted</span>
                              <small>{[s.p.jobTitle, s.p.section].filter(Boolean).join(", ")}</small>
                            </div>
                          )}
                        </li>
                      ))}
                  </ul>
                </div>
              ))}
            </div>
          </Block>

          {dlist.length > 0 && (
            <Block title="Go-live and target dates">
              <ul className="lines">
                {dlist.map((x, i) => {
                  const late = parseDate(x.d)! < parseDate(today())! && !(x.st && DONE.has(x.st));
                  return (
                    <li key={i} className={"date" + (late ? " late" : "")}>
                      <b>{fmtDate(x.d)}</b>
                      <span>
                        {x.what}
                        <small>
                          {x.who}
                          {x.prev ? `, moved from ${x.prev}` : ""}
                          {x.plan ? ", priority due" : ""}
                          {late ? ", date has passed" : ""}
                        </small>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </Block>
          )}

          {tests.length > 0 && (
            <Block title="Testing progress">
              <ul className="lines">
                {tests.map((a, i) => (
                  <li key={i} style={{ padding: "10px 0" }}>
                    <div className="person" style={{ padding: 0 }}>
                      <b>{a.project}</b>
                      <small>{a.who}</small>
                    </div>
                    {a.metrics
                      .filter((m) => pct(m.value) !== null)
                      .map((m, j) => {
                        const v = pct(m.value)!;
                        return (
                          <div key={j} className={"rate" + (/pass/i.test(m.label) && v < 70 ? " low" : "")}>
                            <span>{m.label}</span>
                            <b>{v}%</b>
                            <div className="meter">
                              <i style={{ width: `${v}%` }} />
                            </div>
                          </div>
                        );
                      })}
                  </li>
                ))}
              </ul>
            </Block>
          )}

          {ft.length > 0 && (
            <Block title="Last week's priorities">
              <p className="note">How many showed progress in this update, matched by project name.</p>
              <ul className="lines">
                {ft.map(({ s, f }) => (
                  <li key={s.p.id}>
                    <Link className="person" href={link(s.p.id)}>
                      <b>{s.p.name}</b>
                      <span>
                        {f!.done} of {f!.total}
                      </span>
                      <div className="meter" style={{ marginTop: 6 }}>
                        <i style={{ width: `${(f!.done / f!.total) * 100}%` }} />
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            </Block>
          )}
        </aside>
      </div>
    </>
  );
}

function Block({ title, n, alert, children }: { title: string; n?: number; alert?: boolean; children: React.ReactNode }) {
  return (
    <section className={"block" + (alert ? " alert" : "")}>
      <div className="bh">
        <h2>{title}</h2>
        {n !== undefined && <span className="n">{n}</span>}
      </div>
      {children}
    </section>
  );
}

function Row({ href, title, text, who, children }: { href: string; title: string; text: string; who: string; children: React.ReactNode }) {
  return (
    <Link className="line" href={href}>
      <div>
        <h3>{title}</h3>
        {text && (
          <p>
            <KeyText>{text}</KeyText>
          </p>
        )}
      </div>
      <div className="by">
        {children}
        <small>{who}</small>
      </div>
    </Link>
  );
}
