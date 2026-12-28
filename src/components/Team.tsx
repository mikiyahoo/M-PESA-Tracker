"use client";
import { useState } from "react";
import Link from "next/link";
import { LANES, type Lane, type Priority } from "@/lib/analytics";
import { STATUS, type PersonDTO, type ReportDTO } from "@/lib/report";
import { statusCounts } from "@/lib/analytics";
import { fmtDate } from "@/lib/weeks";
import { Segments } from "./ui";

/** "Mikias Dereje" is MD; a single name keeps its first two letters. */
export function initials(name: string) {
  const w = name.replace(/\(.*?\)/g, "").match(/[\p{L}\p{N}]+/gu) ?? [];
  const first = w[0] ?? "?";
  return (w.length > 1 ? first[0] + w[w.length - 1]![0] : first.slice(0, 2)).toUpperCase();
}

export type Member = { p: PersonDTO; r: ReportDTO | null };

function read({ r }: Member) {
  const counts = statusCounts(r);
  const total = r?.accomplishments.length ?? 0;
  const done = counts.live + counts.completed + counts.delivered;
  const stuck = counts.missed + counts.blocked;
  const share = total ? Math.round((done / total) * 100) : 0;
  const text = !r
    ? "Not submitted"
    : !total
      ? "No items listed"
      : stuck
        ? [counts.blocked && `${counts.blocked} blocked`, counts.missed && `${counts.missed} missed`].filter(Boolean).join(", ")
        : done === total
          ? "All done"
          : `${done} of ${total} done`;
  const now =
    r?.accomplishments.find((a) => a.status === "blocked" || a.status === "missed") ??
    r?.accomplishments.find((a) => STATUS[a.status] && !["live", "completed", "delivered"].includes(a.status));
  return { counts, total, share, stuck, text, now, tone: !r || stuck ? "bad" : total && done === total ? "good" : "" };
}

/** People who need help first, then the least finished. */
export const sortTeam = (list: Member[]) => {
  const rank = (m: Member) => (m.r ? (read(m).stuck ? 0 : 2) : 1);
  return list.slice().sort((a, b) => rank(a) - rank(b) || read(a).share - read(b).share || a.p.name.localeCompare(b.p.name));
};

/** Everyone as a circle: initials in the middle, their items by status around the edge. */
export function TeamCircles({ people, link }: { people: Member[]; link?: (id: string) => string }) {
  return (
    <ul className={"circles" + (people.length <= 6 ? " few" : "")}>
      {people.map((m) => {
        const s = read(m);
        const body = (
          <>
            <span className="orb">
              <svg viewBox="0 0 100 100" aria-hidden="true">
                <circle className={m.r ? "track" : "track none"} cx="50" cy="50" r="42" />
                <Segments counts={s.counts} total={s.total} />
              </svg>
              <span className="ini">{initials(m.p.name)}</span>
              {m.r && s.total > 0 && <span className="share">{s.share}%</span>}
            </span>
            <b>{m.p.name}</b>
            <span className={"say " + s.tone}>{s.text}</span>
            {s.now && <small>{s.now.project}</small>}
          </>
        );
        return (
          <li key={m.p.id}>
            {link && m.r ? (
              <Link className="mate" href={link(m.p.id)}>
                {body}
              </Link>
            ) : (
              <div className="mate">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** The same circles on the dashboard, short at first in a big team. */
export function TeamBoard({ people, link, first = 12 }: { people: Member[]; link: (id: string) => string; first?: number }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <TeamCircles people={all ? people : people.slice(0, first)} link={link} />
      {people.length > first && (
        <button type="button" className="text more" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${people.length}`}
        </button>
      )}
    </>
  );
}

/** High-priority work on a line from stuck to done; each circle is the person who holds it. */
export function PriorityMap({ items, all = items, link }: { items: Priority[]; all?: Priority[]; link?: (id: string) => string }) {
  const lanes = (Object.keys(LANES) as Lane[]).map((k) => ({ k, list: items.filter((x) => x.lane === k), total: all.filter((x) => x.lane === k).length }));
  return (
    <div className="map">
      {lanes.map(({ k, list, total }) => (
        <section key={k} className={"lane " + k + (total ? "" : " none")}>
          <h3>
            <span className="num">{total}</span>
            {LANES[k]}
          </h3>
          <ul>
            {list.map((x, i) => {
              const body = (
                <>
                  <span className="ini" aria-hidden="true">
                    {initials(x.who)}
                  </span>
                  <span>
                    <b>{x.project}</b>
                    <small>
                      {x.who}, {x.why}
                      {x.due && !x.why.includes("Due") ? `, due ${fmtDate(x.due)}` : ""}
                    </small>
                  </span>
                </>
              );
              return (
                <li key={i}>
                  {link ? (
                    <Link className="node" href={link(x.id)}>
                      {body}
                    </Link>
                  ) : (
                    <div className="node">{body}</div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
