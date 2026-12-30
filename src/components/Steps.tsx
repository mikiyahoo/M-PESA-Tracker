"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

/** The current step. Each step is a browser history entry, so the Back button goes one step back and not off the page. */
export function useStep(count: number, first = 0) {
  const [step, setStep] = useState(first);
  const [reach, setReach] = useState(first);
  useEffect(() => {
    const back = () => {
      const n = Number(/^#step-(\d+)$/.exec(window.location.hash)?.[1]);
      setStep(n >= 1 && n <= count ? n - 1 : first);
    };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, [count, first]);
  const go = (n: number, replace = false) => {
    window.history[replace ? "replaceState" : "pushState"](null, "", `#step-${n + 1}`);
    setStep(n);
    setReach((r) => Math.max(r, n));
  };
  return { step, reach, go };
}

/** Keeps an unfinished report in this browser tab, so a reload doesn't lose it. `clear` when it was sent. */
export function useDraft<T>(key: string, data: T, step: number, restore: (data: T, step: number) => void) {
  const now = JSON.stringify(data);
  const first = useRef(now);
  const ready = useRef(false);
  const [kept, setKept] = useState(false);
  useEffect(() => {
    if (ready.current) return;
    ready.current = true;
    try {
      const saved = JSON.parse(sessionStorage.getItem(key) ?? "null");
      if (!saved) return;
      restore(saved.data, saved.step);
      setKept(true);
    } catch {} // storage is off or damaged: start empty
  });
  useEffect(() => {
    if (!ready.current || now === first.current) return;
    try {
      sessionStorage.setItem(key, JSON.stringify({ data: JSON.parse(now), step }));
    } catch {}
  }, [key, now, step]);
  const clear = () => {
    try {
      sessionStorage.removeItem(key);
    } catch {}
  };
  return { kept, clear };
}

/** Team leads send two kinds of report. */
export function Kinds({ now }: { now: "weekly" | "daily" }) {
  return (
    <nav className="kinds" aria-label="Kind of report">
      <Link href="/submit" aria-current={now === "weekly" ? "page" : undefined}>
        Weekly report
      </Link>
      <Link href="/daily" aria-current={now === "daily" ? "page" : undefined}>
        Daily team report
      </Link>
    </nav>
  );
}

/** What is wrong with a step, and the id of the field to go to. */
export type Problem = { text: string; id?: string } | null;

/** One question per page: the progress line and question on red, the fields below, Back and Next at the bottom. */
export default function Steps({
  names,
  titles,
  nav,
  both,
  over,
  lead,
  check,
  send,
  sendLabel,
  sending,
  sendError,
  draft,
  children,
}: {
  names: string[];
  titles: string[];
  nav: ReturnType<typeof useStep>;
  /** This person also sends the other kind of report */
  both?: "weekly" | "daily";
  over?: React.ReactNode;
  lead: React.ReactNode;
  check: (step: number) => Problem;
  send: () => void;
  sendLabel: string;
  sending: boolean;
  sendError: string;
  draft: ReturnType<typeof useDraft>;
  children: React.ReactNode;
}) {
  const { step, reach, go } = nav;
  const last = names.length - 1;
  const [problem, setProblem] = useState<Problem>(null);
  const [mounted, setMounted] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const seen = useRef(step);

  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (seen.current === step) return;
    seen.current = step;
    window.scrollTo(0, 0);
    if (!problem) title.current?.focus({ preventScroll: true });
  }, [step, problem]);
  // After the step with the problem is on the page
  useEffect(() => {
    if (problem?.id) document.getElementById(problem.id)?.focus();
  }, [problem]);

  const move = (n: number) => {
    setProblem(null);
    go(n);
  };
  function next(e: React.FormEvent) {
    e.preventDefault();
    if (step < last) {
      const p = check(step);
      if (p) setProblem({ ...p });
      else move(step + 1);
      return;
    }
    for (let i = 0; i < last; i++) {
      const p = check(i);
      if (!p) continue;
      go(i);
      return setProblem({ ...p });
    }
    setProblem(null);
    send();
  }
  const error = problem?.text || (step === last ? sendError : "");

  return (
    <>
      <div className="head wiz">
        <div>
          {both && <Kinds now={both} />}
          <ol className="prog" aria-label="Steps">
            {names.map((n, i) => (
              <li key={n} data-on={i <= step || undefined}>
                <button type="button" disabled={i > reach} aria-current={i === step ? "step" : undefined} onClick={() => i !== step && move(i)}>
                  <span>{n}</span>
                </button>
              </li>
            ))}
          </ol>
          <h1 ref={title} tabIndex={-1}>
            {titles[step]}
          </h1>
          <p className="lead">{lead}</p>
        </div>
      </div>
      <form className="wizform" onSubmit={next} onChange={() => problem && setProblem(null)} noValidate>
        {draft.kept && (
          <p className="banner">
            We kept what you filled in before.{" "}
            <button
              type="button"
              className="text"
              onClick={() => {
                draft.clear();
                window.history.replaceState(null, "", window.location.pathname + window.location.search);
                window.location.reload();
              }}
            >
              Start again
            </button>
          </p>
        )}
        {over}
        {children}
        <div className="sbar">
          <span className={error ? "err" : "note"} role={error ? "alert" : undefined}>
            {error || `Step ${step + 1} of ${names.length}`}
          </span>
          {step > 0 && (
            <button type="button" onClick={() => move(step - 1)}>
              Back
            </button>
          )}
          <button className="pri" disabled={sending || !mounted}>
            {step < last ? (step === last - 1 ? "Review" : "Next") : sending ? "Submitting…" : sendLabel}
          </button>
        </div>
      </form>
    </>
  );
}

/** A list the person adds to: each entry has its own fields and a remove button. */
export function Entries({
  count,
  add,
  onAdd,
  empty,
  max = 20,
  children,
}: {
  count: number;
  add: string;
  onAdd: () => void;
  empty: string;
  max?: number;
  children: React.ReactNode;
}) {
  return (
    <>
      <div className="items">{count ? children : <p className="mut">{empty}</p>}</div>
      {count < max && (
        <button type="button" className="add" onClick={onAdd}>
          {add}
        </button>
      )}
    </>
  );
}

/** One part of the last step, with a way back to change it. */
export function Check({ title, onChange, children }: { title: string; onChange: () => void; children: React.ReactNode }) {
  return (
    <section className="block">
      <div className="bh">
        <h2>{title}</h2>
        <button type="button" className="text" onClick={onChange} aria-label={`Change: ${title}`}>
          Change
        </button>
      </div>
      {children}
    </section>
  );
}

/** A few choices shown next to each other instead of in a menu. */
export function Choice<T extends string, V extends T>({
  label,
  name,
  value,
  options,
  show,
  onChange,
}: {
  label: string;
  name: string;
  value: T;
  options: readonly V[];
  /** Longer words for an option */
  show?: Record<V, string>;
  onChange: (v: V) => void;
}) {
  return (
    <fieldset className="choice">
      <legend>{label}</legend>
      <div>
        {options.map((o) => (
          <label key={o}>
            <input type="radio" name={name} checked={o === value} onChange={() => onChange(o)} />
            {show?.[o] ?? o}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

type Row = { name: string; high?: boolean; lines: string[]; side?: React.ReactNode; date?: string };
/** Entries as they will be sent, for the last step of both reports. */
export function Sum({ rows }: { rows: Row[] }) {
  if (!rows.length) return <p className="mut">Nothing added.</p>;
  return (
    <ul className="lines sum">
      {rows.map((r, i) => (
        <li key={i}>
          <div>
            <b>{r.name}</b>
            {r.high && <span className="hi">High priority</span>}
            {r.lines
              .filter((x) => x.trim())
              .map((x, j) => (
                <p key={j}>{x}</p>
              ))}
          </div>
          <div>
            {r.side}
            {r.date && <small>{r.date}</small>}
          </div>
        </li>
      ))}
    </ul>
  );
}
