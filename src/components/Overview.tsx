"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { followThrough, pct, statusCounts } from "@/lib/analytics";
import { CHALLENGE_KIND, DONE, STATUS, type PersonDTO, type ReportDTO, type TeamData } from "@/lib/report";
import { fmtDate, parseDate, prevWeek, today, weekLabel, weekShort } from "@/lib/weeks";
import { Kpi, Legend, Stack, plural } from "./ui";

export default function Overview({ data, aiEnabled, aiName, defaultDept }: { data: TeamData; aiEnabled: boolean; aiName: string; defaultDept: string }) {
  const router = useRouter();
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
  const sects = [...new Set(all.filter((p) => !deptOk || p.departmentId === deptOk).map((p) => p.section).filter(Boolean))].sort();
  const sectOk = sects.includes(section) ? section : "";
  const scope = all.filter((p) => (!deptOk || p.departmentId === deptOk) && (!sectOk || p.section === sectOk));
  const scopeIds = new Set(scope.map((p) => p.id));
  // Every week anyone visible reported, so a filter can still show who hasn't submitted that week
  const weeks = [...new Set(data.reports.map((r) => r.week))].sort();

  const header = (title: string, sub?: string) => (
    <div className="head">
      <div>
        {sub && <p className="sub">{sub}</p>}
        <h1>{title}</h1>
      </div>
      <div className="row">
        {filters()}
      </div>
    </div>
  );
  function filters() {
    return (
      <>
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
        {weeks.length > 0 && (
          <label className="f">
            Week
            <select value={k} onChange={(e) => (setWeek(e.target.value), setDigest({ text: "", status: "" }))}>
              {weeks
                .slice()
                .reverse()
                .map((w) => (
                  <option key={w} value={w}>
                    {weekLabel(w)}
                  </option>
                ))}
            </select>
          </label>
        )}
      </>
    );
  }

  const k = week && weeks.includes(week) ? week : weeks[weeks.length - 1];
  if (!all.length)
    return (
      <>
        {header("Team weekly status")}
        <div className="empty">
          <h2>No one in your team yet</h2>
          <p className="mut">People appear here once they sign in and choose their department, or an admin assigns them one.</p>
        </div>
      </>
    );
  if (!k)
    return (
      <>
        {header("Team weekly status")}
        <div className="empty">
          <h2>No reports yet</h2>
          <p className="mut">When team members submit their Weekly Status Updates, progress, priorities, missed targets and support needs show up here.</p>
          <p>
            <a className="btn pri" href="/submit">
              Submit a report
            </a>
          </p>
        </div>
      </>
    );

  const prevK = prevWeek(k);
  const subs = scope.map((p) => ({ p, r: repFor(p, k), prev: repFor(p, prevK) }));
  const inn = subs.filter((s) => s.r) as { p: PersonDTO; r: ReportDTO; prev: ReportDTO | null }[];
  const acc = inn.flatMap((s) => s.r.accomplishments.map((a) => ({ ...a, who: s.p.name })));
  const tot = statusCounts({ accomplishments: acc });
  const done = tot.live + tot.completed + tot.delivered;
  const missed = acc.filter((a) => a.status === "missed" || a.status === "blocked");
  const chal = inn.flatMap((s) => s.r.challenges.filter((c) => c.title || c.detail).map((c) => ({ ...c, who: s.p.name })));
  const plans = inn.reduce((n, s) => n + s.r.plan.length, 0);
  const wi = weeks.indexOf(k);
  const tw = weeks.slice(Math.max(0, wi - 7), wi + 1);
  const tdata = tw.map((w) => {
    const rs = scope.map((p) => repFor(p, w)).filter(Boolean) as ReportDTO[];
    const a = rs.flatMap((r) => r.accomplishments);
    return { w, t: a.length, dn: a.filter((x) => DONE.has(x.status)).length, n: rs.length };
  });
  const tmax = Math.max(1, ...tdata.map((x) => x.t));
  const pm = new Map<string, { n: number; who: Set<string> }>();
  acc.forEach((a) => {
    const key = (a.project || "Other").trim();
    const v = pm.get(key) ?? { n: 0, who: new Set() };
    v.n++;
    v.who.add(a.who);
    pm.set(key, v);
  });
  const proj = [...pm.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 10);
  const pmax = Math.max(1, ...proj.map((p) => p[1].n));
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
  const open = (id: string) => router.push(`/reports?person=${id}&week=${k}`);
  const finding = `${inn.length} of ${plural(scope.length, "update")} in · ${done} done · ${missed.length} missed`;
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

  return (
    <>
      {header(finding, `Week of ${weekLabel(k)}${deptName ? " · " + deptName : ""}${sectOk ? " · " + sectOk : ""}`)}
      <div className="kpis">
        <Kpi value={`${inn.length}/${scope.length}`} label="Updates submitted" />
        <Kpi value={acc.length} label="Items reported" />
        <Kpi value={done} label="Live, completed or delivered" />
        <Kpi value={missed.length} label="Missed targets or blocked" warn={missed.length > 0} />
        <Kpi value={chal.length} label="Support asks and risks" warn={chal.length > 0} />
        <Kpi value={plans} label="Priorities this week" />
      </div>
      <div className="grid2">
        <div className="panel">
          <h2>Where each person&apos;s work stands</h2>
          <Legend />
          {[...groups.keys()].sort().map((g) => (
            <div key={g}>
              <div className="dept">{g}</div>
              {groups
                .get(g)!
                .slice()
                .sort((a, b) => Number(!!b.r) - Number(!!a.r) || a.p.name.localeCompare(b.p.name))
                .map((s) => (
                  <div key={s.p.id} className={"prow" + (s.r ? "" : " missing")} onClick={() => s.r && open(s.p.id)}>
                    <div className="nm">
                      {s.p.name}
                      <small>{[s.p.jobTitle, s.p.section].filter(Boolean).join(" · ")}</small>
                    </div>
                    <Stack counts={statusCounts(s.r)} />
                    <div className="n">{s.r ? plural(s.r.accomplishments.length, "item") : "Not submitted"}</div>
                  </div>
                ))}
            </div>
          ))}
        </div>
        <div className="panel">
          <h2>Activity, last {plural(tdata.length, "week")}</h2>
          <div className="legend">
            <span>
              <i style={{ background: "var(--g)" }} />
              Live, completed or delivered
            </span>
            <span>
              <i style={{ background: "#b9dcbb" }} />
              Other progress
            </span>
          </div>
          <div className="cols">
            {tdata.map((x) => (
              <div key={x.w} className={"col" + (x.w === k ? " sel" : "")} onClick={() => setWeek(x.w)} title={plural(x.n, "update")}>
                <span className="v">{x.t}</span>
                <div className="bar" style={{ height: `${(x.t / tmax) * 100}%` }}>
                  <i style={{ height: `${x.t ? (x.dn / x.t) * 100 : 0}%`, background: "var(--g)" }} />
                  <i style={{ flex: 1, background: "#b9dcbb" }} />
                </div>
                <span className="l">{weekShort(x.w)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="grid2">
        <div className="panel tint">
          <h2>Missed targets and support needed</h2>
          {missed.length || chal.length ? (
            <div className="chal">
              {missed.map((a, i) => (
                <div key={"m" + i}>
                  <b>
                    {STATUS[a.status][0]} · {a.project}
                  </b>
                  <p>{a.summary}</p>
                  <small>{a.who}</small>
                </div>
              ))}
              {chal.map((c, i) => (
                <div key={"c" + i}>
                  <b>
                    {CHALLENGE_KIND[c.kind]} · {c.title}
                  </b>
                  {c.detail && <p>{c.detail}</p>}
                  <small>{c.who}</small>
                </div>
              ))}
            </div>
          ) : (
            <p className="mut">No missed targets, escalations or risks this week.</p>
          )}
        </div>
        <div className="panel">
          <h2>Testing progress</h2>
          <p className="note" style={{ margin: "-6px 0 12px" }}>
            UAT and Beta execution and pass rates reported this week.
          </p>
          {tests.length ? (
            <div className="tests">
              {tests.map((a, i) => (
                <div className="test" key={i}>
                  <div className="tt">
                    <b>{a.project}</b>
                    <span>{a.who}</span>
                  </div>
                  {a.metrics
                    .filter((m) => pct(m.value) !== null)
                    .map((m, j) => {
                      const v = pct(m.value)!;
                      const pass = /pass/i.test(m.label);
                      return (
                        <div key={j} className={"mrow" + (pass ? " pass" : "") + (pass && v < 70 ? " low" : "")}>
                          <span>{m.label}</span>
                          <div className="meter">
                            <i style={{ width: `${v}%` }} />
                          </div>
                          <b>{v}%</b>
                        </div>
                      );
                    })}
                </div>
              ))}
            </div>
          ) : (
            <p className="mut">No test rates reported this week.</p>
          )}
        </div>
      </div>
      <div className="grid2">
        <div className="panel">
          <h2>Projects moved this week</h2>
          {proj.length ? (
            proj.map(([p, v]) => (
              <div className="proj" key={p}>
                <span className="t" title={[...v.who].join(", ")}>
                  {p}
                </span>
                <div className="b" style={{ width: `${(v.n / pmax) * 100}%` }} />
                <span className="c">{v.n}</span>
              </div>
            ))
          ) : (
            <p className="mut">No items reported this week.</p>
          )}
        </div>
        <div className="panel">
          <h2>Go-live and target dates</h2>
          {dlist.length ? (
            <div className="dates">
              {dlist.map((x, i) => {
                const late = parseDate(x.d)! < parseDate(today())! && !(x.st && DONE.has(x.st));
                return (
                  <div key={i}>
                    <span className={"d" + (late ? " late" : "")}>{fmtDate(x.d)}</span>
                    <span>
                      {x.what}
                      <small>
                        {x.who}
                        {x.prev ? " · moved from " + x.prev : ""}
                        {x.plan ? " · priority due" : ""}
                      </small>
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="mut">No target dates mentioned this week.</p>
          )}
        </div>
      </div>
      <div className="grid2">
        <div className="panel">
          <h2>Did last week&apos;s priorities get done?</h2>
          <p className="note" style={{ margin: "-6px 0 12px" }}>
            Matched by project name between the previous week&apos;s priorities and this week&apos;s update.
          </p>
          {ft.length ? (
            <div className="ft">
              {ft.map(({ s, f }) => (
                <div className="fr" key={s.p.id} onClick={() => open(s.p.id)} style={{ cursor: "pointer" }}>
                  <span>{s.p.name}</span>
                  <div className="meter">
                    <i style={{ width: `${(f!.done / f!.total) * 100}%` }} />
                  </div>
                  <span className="n mut">
                    {f!.done} of {f!.total}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="mut">Needs an update for both this week and the week before.</p>
          )}
        </div>
        <div className="panel">
          <h2>Team summary</h2>
          <p className="note" style={{ margin: "-6px 0 12px" }}>
            {aiEnabled ? aiName[0].toUpperCase() + aiName.slice(1) : "The AI reader"} writes a short brief of this week from the updates shown.
          </p>
          <div className="row">
            <button className="pri" onClick={writeSummary} disabled={!aiEnabled || !inn.length || digest.status === "Writing…"}>
              Write the summary
            </button>
            <a className="btn" href={exportUrl}>
              Download the week (Word)
            </a>
          </div>
          {!aiEnabled && <p className="note">No AI reader is set up on this server yet, so the summary is unavailable.</p>}
          {digest.status && <p className="note">{digest.status}</p>}
          {digest.text && <div className="digest">{digest.text}</div>}
        </div>
      </div>
    </>
  );
}
