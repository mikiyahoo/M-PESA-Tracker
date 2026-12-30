"use client";
import { useEffect, useRef, useState } from "react";
import { keyParts } from "@/lib/keywords";
import { STATUS, STATUS_KEYS, type StatusKey } from "@/lib/report";
import { addDays, lastWeek, parseDate, weekLabel, weekShort, ymd } from "@/lib/weeks";

export const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** Report text with its key words in bold. Only the look changes: the saved text stays as written. */
export function KeyText({ children }: { children: string }) {
  return <>{keyParts(children).map((x, i) => (x.key ? <strong key={i}>{x.text}</strong> : x.text))}</>;
}

const TONE: Record<string, string> = {
  Blocker: "bad",
  Challenge: "fair",
  "On track": "good",
  "At risk": "fair",
  "Off track": "bad",
  Decision: "bad",
  Help: "fair",
  Win: "good",
  Risk: "bad",
  "Coming up": "fair",
};
export const Tag = ({ children }: { children: string }) => <span className={"tag " + (TONE[children] ?? "")}>{children}</span>;

/** A status as a coloured dot and its name. The text stays in ink so it reads on any background. */
export function Status({ k }: { k: StatusKey }) {
  const s = STATUS[k] ?? STATUS.in_progress;
  return (
    <span className="st">
      <i className="dot" style={{ background: s[1] }} />
      {s[0]}
    </span>
  );
}

/** The same status, as a menu that saves when changed. */
export function StatusPick({ k, label, onPick }: { k: StatusKey; label: string; onPick: (k: StatusKey) => void }) {
  return (
    <span className="pick">
      <i className="dot" style={{ background: (STATUS[k] ?? STATUS.in_progress)[1] }} />
      <select aria-label={`Status of ${label}`} value={k} onChange={(e) => onPick(e.target.value as StatusKey)}>
        {STATUS_KEYS.map((s) => (
          <option key={s} value={s}>
            {STATUS[s][0]}
          </option>
        ))}
      </select>
    </span>
  );
}

const ICONS = {
  check: "M5 12.5l4.5 4.5L19 7.5",
  clock: "M12 7v5l3.5 2M12 3a9 9 0 100 18 9 9 0 000-18z",
  arrow: "M5 12h14M13 6l6 6-6 6",
  alert: "M12 8v5M12 16.5v.1M10.6 4.2L2.9 17.6A1.6 1.6 0 004.3 20h15.4a1.6 1.6 0 001.4-2.4L13.4 4.2a1.6 1.6 0 00-2.8 0z",
  chat: "M20 11.5a7.5 7.5 0 01-11 6.6L4 19.5l1.4-4.6A7.5 7.5 0 1120 11.5z",
  flag: "M6 21V4M6 5h11l-2 4 2 4H6",
  people: "M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5M16 4.6a3.5 3.5 0 010 6M17.5 14.9c2.1.7 3.5 2.6 3.5 5.1",
  play: "M8 5l11 7-11 7z",
  upload: "M12 16V5M7.5 9L12 4.5 16.5 9M5 19.5h14",
} as const;
export type IconName = keyof typeof ICONS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      width="1em"
      height="1em"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={ICONS[name]} />
    </svg>
  );
}

/** Items by status as the coloured parts of a circle (100 by 100 drawing). */
export function Segments({ counts, total }: { counts: Record<StatusKey, number>; total: number }) {
  const len = 2 * Math.PI * 42;
  const shown = STATUS_KEYS.filter((k) => counts[k]);
  const gap = shown.length > 1 ? 3 : 0;
  let from = 0;
  return shown.map((k) => {
    const part = (counts[k] / total) * len;
    const at = from;
    from += part;
    return (
      <circle
        key={k}
        cx="50"
        cy="50"
        r="42"
        style={{ stroke: STATUS[k][1] }}
        strokeDasharray={`${Math.max(1, part - gap)} ${len}`}
        strokeDashoffset={-at}
        transform="rotate(-90 50 50)"
      >
        <title>{`${STATUS[k][0]}: ${counts[k]}`}</title>
      </circle>
    );
  });
}

/** Items by status around a ring, with the share that is done in the middle. */
function Ring({ counts, total, done }: { counts: Record<StatusKey, number>; total: number; done: number }) {
  return (
    <svg className="ring" viewBox="0 0 100 100" role="img" aria-label={`${done} of ${total} done`}>
      <circle cx="50" cy="50" r="42" />
      <Segments counts={counts} total={total} />
      <text x="50" y="51" textAnchor="middle" dominantBaseline="middle">
        {total ? Math.round((done / total) * 100) : 0}%
      </text>
    </svg>
  );
}

/** The wide top card: how much is done, and what the rest is waiting on. */
export function ProgressCard({ counts }: { counts: Record<StatusKey, number> }) {
  const total = STATUS_KEYS.reduce((n, k) => n + counts[k], 0);
  const done = counts.live + counts.completed + counts.delivered;
  return (
    <div className="card progress" aria-live="polite">
      <Ring counts={counts} total={total} done={done} />
      <div>
        <h2>
          {done} of {plural(total, "item")} done
        </h2>
        <div className="key">
          {STATUS_KEYS.filter((k) => counts[k]).map((k) => (
            <span key={k}>
              <i style={{ background: STATUS[k][1] }} />
              {STATUS[k][0]} {counts[k]}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

export function Card({ value, label, icon, warn }: { value: React.ReactNode; label: string; icon: IconName; warn?: boolean }) {
  return (
    <div className={"card" + (warn ? " warn" : "")}>
      <span className="disc">
        <Icon name={icon} />
      </span>
      <b>{value}</b>
      <span>{label}</span>
    </div>
  );
}

export function Stack({ counts }: { counts: Record<StatusKey, number> }) {
  const shown = STATUS_KEYS.filter((k) => counts[k]);
  return (
    <div className="stack" role="img" aria-label={shown.map((k) => `${STATUS[k][0]} ${counts[k]}`).join(", ") || "No items"}>
      {shown.map((k) => (
        <i key={k} style={{ flex: counts[k], background: STATUS[k][1] }} title={`${STATUS[k][0]}: ${counts[k]}`} />
      ))}
    </div>
  );
}

/** Eight calendar weeks in a row, gaps included, ending at the newest week unless an older one is picked. */
export function stripWeeks(reported: string[], picked?: string | null, count = 8) {
  const newest = [...reported, lastWeek()].sort().at(-1)!;
  const window = (end: string) => Array.from({ length: count }, (_, i) => ymd(addDays(parseDate(end)!, (i - count + 1) * 7)));
  const recent = window(newest);
  return picked && picked < recent[0] ? window(picked) : recent;
}

export type StripWeek = { week: string; total: number; done: number; note: string; off?: boolean };

/** The week strip: how much was reported each week, and the way to move between weeks. */
export function WeekStrip({ weeks, picked, onPick }: { weeks: StripWeek[]; picked: string; onPick: (week: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const max = Math.max(1, ...weeks.map((w) => w.total));
  useEffect(() => {
    const el = box.current;
    const on = el?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (el && on) el.scrollLeft = on.offsetLeft - el.offsetLeft - el.clientWidth + on.offsetWidth * 1.5;
  }, [picked]);
  return (
    <>
      <div className="strip" ref={box} role="group" aria-label="Choose a week">
        {weeks.map((w) => (
          <button key={w.week} type="button" aria-pressed={w.week === picked} disabled={w.off} onClick={() => onPick(w.week)} title={weekLabel(w.week)}>
            <div className="plot">
              {w.total > 0 && <span>{w.total}</span>}
              <div className="bar" style={{ height: `${(w.total / max) * 72}%` }}>
                <i style={{ flex: w.total - w.done }} />
                <i style={{ flex: w.done }} />
              </div>
            </div>
            <b>{weekShort(w.week)}</b>
            <small>{w.note}</small>
          </button>
        ))}
      </div>
      <div className="key">
        <span>
          <i style={{ background: "var(--g)" }} />
          Live, completed or delivered
        </span>
        <span>
          <i style={{ background: "var(--g-soft)" }} />
          Everything else reported
        </span>
      </div>
    </>
  );
}

/** A long list that starts short. */
export function Lines({ items, first = 6 }: { items: React.ReactNode[]; first?: number }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <ul className="lines">
        {(all ? items : items.slice(0, first)).map((x, i) => (
          <li key={i}>{x}</li>
        ))}
      </ul>
      {items.length > first && (
        <button type="button" className="text more" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${items.length}`}
        </button>
      )}
    </>
  );
}
