"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { followThrough, statusCounts } from "@/lib/analytics";
import { STATUS, STATUS_KEYS, type TeamData } from "@/lib/report";
import { fmt, fmtDate, nextWeek, prevWeek, weekLabel } from "@/lib/weeks";
import { Kpi, Stack } from "./ui";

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
  const [del, setDel] = useState<{ armed: boolean; msg: string }>({ armed: false, msg: "" });

  if (!withReports.length)
    return (
      <>
        <div className="head">
          <div>
            <h1>Reports</h1>
          </div>
        </div>
        <div className="empty">
          <h2>No reports yet</h2>
          <p className="mut">Submitted updates appear here, one per person per week.</p>
          <p>
            <a className="btn pri" href="/submit">
              Submit your weekly update
            </a>
          </p>
        </div>
      </>
    );

  const person = withReports.find((p) => p.id === personId) ?? withReports.find((p) => p.id === me) ?? withReports[0];
  const mine = data.reports.filter((r) => r.userId === person.id).sort((a, b) => b.week.localeCompare(a.week));
  const r = mine.find((x) => x.week === week) ?? mine[0];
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
    const q = new URLSearchParams();
    if (p) q.set("person", p);
    if (w) q.set("week", w);
    window.history.replaceState(null, "", "/reports?" + q);
  };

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

  return (
    <>
      <div className="head">
        <div>
          <p className="sub">{[person.jobTitle, person.department, person.section].filter(Boolean).join(" · ")}</p>
          <h1>{person.name}</h1>
          <p className="sub">
            Submitted {fmt(new Date(r.submittedAt))}
            {r.source ? " · from " + r.source : ""}
          </p>
        </div>
        <div className="row">
          {withReports.length > 1 && (
            <label className="f">
              Person
              <select value={person.id} onChange={(e) => choose(e.target.value)}>
                {[...grouped.keys()].sort().map((g) => (
                  <optgroup key={g} label={g}>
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
          <label className="f">
            Week
            <select value={k} onChange={(e) => choose(person.id, e.target.value)}>
              {mine.map((x) => (
                <option key={x.week} value={x.week}>
                  {weekLabel(x.week)}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      <div className="kpis">
        <Kpi value={r.accomplishments.length} label="Items in last week's update" />
        <Kpi value={c.live + c.completed + c.delivered} label="Live, completed or delivered" />
        <Kpi value={c.missed + c.blocked} label="Missed or blocked" warn={c.missed + c.blocked > 0} />
        <Kpi value={sup.length} label="Support asks" warn={sup.length > 0} />
        <Kpi value={r.plan.length} label="This week's priorities" />
      </div>
      <div className="panel">
        <Stack counts={c} height={22} />
        <div className="legend" style={{ margin: "10px 0 0" }}>
          {STATUS_KEYS.filter((s) => c[s]).map((s) => (
            <span key={s}>
              <i style={{ background: STATUS[s][1] }} />
              {STATUS[s][0]} {c[s]}
            </span>
          ))}
        </div>
      </div>
      <div className="sheet">
        <p className="wk">
          Weekly Updates: {r.weekNo ? r.weekNo + "/" : ""}
          {fmtDate(nextMon)} ({weekLabel(k)})
        </p>
        <div className="sh">1. Last week update</div>
        <div className="upd">
          {r.accomplishments.length ? (
            r.accomplishments.map((a, i) => {
              const s = STATUS[a.status] ?? STATUS.in_progress;
              return (
                <div key={i} className={a.status === "missed" || a.status === "blocked" ? "miss" : ""}>
                  <div className="uh">
                    <h3>
                      <span className="no">1.{i + 1}</span>
                      {a.project}
                    </h3>
                    <span className="tag" style={{ background: s[1] }}>
                      {s[0]}
                    </span>
                  </div>
                  {a.summary && <p>{a.summary}</p>}
                  {a.items.length > 0 && (
                    <ul>
                      {a.items.map((x, j) => (
                        <li key={j}>{x}</li>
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
              );
            })
          ) : (
            <p className="mut">Nothing listed.</p>
          )}
        </div>
        {f && (
          <>
            <div className="sh">Last week&apos;s priorities, followed up</div>
            <div className="panel">
              <p style={{ margin: "0 0 8px" }}>
                <b>
                  {f.done} of {f.total}
                </b>{" "}
                priorities show progress in this update.
              </p>
              <ul className="carry">
                {f.res.map((x, i) => (
                  <li key={i}>
                    <span className={x.hit ? "ok" : "no"}>{x.hit ? "Reported" : x.miss ? "Missed" : "Not mentioned"}</span> · {x.project}
                  </li>
                ))}
              </ul>
            </div>
          </>
        )}
        <div className="sh">2. This week&apos;s priorities ({weekLabel(nextMon)})</div>
        {r.plan.length ? (
          <div className="ptab">
            <table>
              <thead>
                <tr>
                  <th>No</th>
                  <th>Project/Product</th>
                  <th>Expected outcomes or key deliverables</th>
                </tr>
              </thead>
              <tbody>
                {r.plan.map((p, i) => (
                  <tr key={i}>
                    <td>{i + 1}</td>
                    <td>{p.project}</td>
                    <td>
                      {p.items.length > 1 ? (
                        <ul>
                          {p.items.map((x, j) => (
                            <li key={j}>{x}</li>
                          ))}
                        </ul>
                      ) : (
                        p.items[0] || ""
                      )}
                      {p.due && <b> Due {fmtDate(p.due)}</b>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mut">No priorities listed.</p>
        )}
        <div className="extra">
          <div>
            <b>Fears, uncertainties, doubts:</b> {fud.length ? fud.map((x) => x.title + (x.detail ? " – " + x.detail : "")).join("; ") : "None"}
          </div>
          <div>
            <b>Support &amp; escalations:</b> {sup.length ? sup.map((x) => x.title + (x.detail ? " – " + x.detail : "")).join("; ") : "None"}
          </div>
          {r.personal && (
            <div>
              <b>Personal:</b> {r.personal}
            </div>
          )}
        </div>
      </div>
      <div className="row" style={{ marginTop: 22 }}>
        <a className="btn" href={`/api/export?person=${person.id}&week=${k}`}>
          Download this week (Word)
        </a>
        <a className="btn" href={`/api/export?person=${person.id}`}>
          Download all weeks
        </a>
        {r.hasFile && (
          <a className="btn" href={`/api/reports/${r.id}/file`}>
            Original file
          </a>
        )}
        {own && (
          <a className="btn" href={`/submit?edit=${k}`}>
            Edit this week
          </a>
        )}
        {(own || isAdmin) && (
          <button className="del" onClick={remove}>
            {del.armed ? "Click again to delete" : "Delete this week"}
          </button>
        )}
        {del.msg && <span className="note">{del.msg}</span>}
      </div>
    </>
  );
}
