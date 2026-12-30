"use client";
import { useState } from "react";
import { cleanDaily, healthOf, KINDS, NEED_TEXT, NEEDS, NOTE_TYPES, readNumber, showNumber, typedNumber, type Daily as Content } from "@/lib/daily";
import { DONE, STATUS, type StatusKey } from "@/lib/report";
import type { DailyStart } from "@/lib/today";
import { fmtDate, parseDate } from "@/lib/weeks";
import Steps, { Check, Choice, Entries, Kinds, Sum, useDraft, useStep, type Problem } from "./Steps";
import { Status, Tag } from "./ui";

const NAMES = ["Now", "Next", "Challenges", "Numbers", "Review"];
const LAST = NAMES.length - 1;
type Typed = { now: string; target: string };

const some = {
  top: (t: Content["top"][number]) => !!(t.what.trim() || t.why.trim() || t.due),
  project: (p: Content["projects"][number]) => !!(p.name.trim() || p.next.trim() || p.due),
  note: (n: Content["notes"][number]) => !!(n.what.trim() || n.details.trim() || n.date),
};

export default function Daily({ userId, userName, from, many, ceo }: { userId: string; userName: string; from: DailyStart; many: boolean; ceo: boolean }) {
  const { team, day, limits, sentBy } = from;
  const newTop = (): Content["top"][number] => ({ what: "", why: "", kind: "Blocker", need: "Decision", who: userName, due: "", since: day });
  const newProject = (): Content["projects"][number] => ({ name: "", next: "", status: "in_progress", who: userName, due: "" });
  const [data, setData] = useState<Content>(() => (from.start.projects.length ? from.start : { ...from.start, projects: [newProject()] }));
  // Numbers stay as typed until they are sent, so "98." or "1,2" isn't changed under the person's fingers
  const [typed, setTyped] = useState<Typed[]>(() =>
    from.start.numbers.map((m) => ({ now: typedNumber(m.now, m.unit), target: typedNumber(m.target, m.unit) })),
  );
  const nav = useStep(NAMES.length, sentBy ? LAST : 0);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const draft = useDraft(`daily:${userId}:${team}:${day}`, { data, typed }, nav.step, (d, step) => {
    setData(d.data);
    setTyped(d.typed);
    nav.go(step, true);
  });
  const update = (fn: (d: Content) => void) =>
    setData((d) => {
      const copy = structuredClone(d);
      fn(copy);
      return copy;
    });
  const type = (i: number, x: Partial<Typed>) => setTyped((l) => l.map((t, j) => (j === i ? { ...t, ...x } : t)));

  const numbers = data.numbers.map((m, i) => {
    const x = { ...m, now: readNumber(typed[i].now, m.unit), target: readNumber(typed[i].target, m.unit) };
    return { ...x, ...healthOf(x, limits) };
  });

  const open = data.projects.filter((p) => p.name.trim() && !DONE.has(p.status));

  function check(step: number): Problem {
    const first = <T,>(list: T[], bad: (x: T) => boolean, text: string, id: string): Problem => {
      const i = list.findIndex(bad);
      return i < 0 ? null : { text, id: `${id}-${i}` };
    };
    const words = "Say in a few words what it is.";
    if (step === 0) return first(data.projects, (p) => some.project(p) && !p.name.trim(), words, "project");
    if (step === 1) return first(data.projects, (p) => open.includes(p) && !p.next.trim(), "Write what you will do next.", "next");
    if (step === 2) return first(data.top, (t) => some.top(t) && !t.what.trim(), words, "top");
    return (
      first(numbers, (m) => Number.isNaN(m.now), "Write a number, such as 1,250 or 98.2.", "now") ??
      first(numbers, (m) => Number.isNaN(m.target), "Write a number, such as 1,250 or 98.2.", "target") ??
      first(numbers.slice(0, 1), (m) => m.now === null, "Add today's number for your main goal.", "now") ??
      first(data.notes, (n) => some.note(n) && !n.what.trim(), words, "note")
    );
  }

  const content = (): Content =>
    cleanDaily({
      ...data,
      numbers: numbers.map(({ name, meaning, unit, target, now, before, better }) => ({ name, meaning, unit, target, now, before, better })),
    });

  async function send() {
    setSending(true);
    setError("");
    try {
      const res = await fetch("/api/daily", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ team, content: content() }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      draft.clear();
      setSent(true);
      window.scrollTo(0, 0);
    } catch (e) {
      setError("Could not submit: " + ((e as Error).message || "error"));
    }
    setSending(false);
  }

  const date = parseDate(day)!.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  const here = `/daily?team=${encodeURIComponent(team)}`;

  if (sent)
    return (
      <>
        <div className="head wiz">
          <div>
            <Kinds now="daily" />
            <h1 role="status">Your report is in</h1>
            <p className="lead">
              {team}, {date}. The CEO&apos;s page shows it now.
            </p>
          </div>
        </div>
        <div className="wizform">
          <div className="block row">
            {ceo && (
              <a className="btn pri" href="/today">
                Open the CEO&apos;s page
              </a>
            )}
            {many && (
              <a className="btn" href="/daily">
                Report for another team
              </a>
            )}
            <a className="btn" href={here}>
              Change this report
            </a>
          </div>
        </div>
      </>
    );

  return (
    <Steps
      names={NAMES}
      titles={["What is your team doing now?", "What will you do next?", "What is in your way?", "What are today's numbers?", "Check your report"]}
      nav={nav}
      both="daily"
      lead={
        <>
          <b>{team}</b>, {date}.{" "}
          {
            [
              "Start with the most important work.",
              "One short line for each.",
              "Challenges and blockers, and what you need from the CEO. Go on if there is nothing.",
              "The first number is your main goal.",
              sentBy ? `${sentBy} already sent this report. Submit again to replace it.` : "The CEO's page shows it as soon as you submit it.",
            ][nav.step]
          }
        </>
      }
      check={check}
      send={send}
      sendLabel={sentBy ? "Submit changes" : "Submit report"}
      sending={sending}
      sendError={error}
      draft={draft}
    >
      {nav.step === 0 && (
        <section className="block">
          <Entries count={data.projects.length} add="Add another" empty="Nothing added." onAdd={() => update((d) => void d.projects.push(newProject()))}>
            {data.projects.map((p, i) => (
              <div className="item" key={i}>
                <div className="cols">
                  <label className="f">
                    What is it?
                    <input
                      id={`project-${i}`}
                      type="text"
                      maxLength={200}
                      value={p.name}
                      onChange={(e) => update((d) => void (d.projects[i].name = e.target.value))}
                    />
                  </label>
                  <label className="f">
                    Status
                    <select value={p.status} onChange={(e) => update((d) => void (d.projects[i].status = e.target.value as StatusKey))}>
                      {Object.entries(STATUS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v[0]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="f">
                    Due date (optional)
                    <input type="date" value={p.due} onChange={(e) => update((d) => void (d.projects[i].due = e.target.value))} />
                  </label>
                </div>
                <button type="button" className="text del" onClick={() => update((d) => void d.projects.splice(i, 1))}>
                  Remove
                </button>
              </div>
            ))}
          </Entries>
        </section>
      )}

      {nav.step === 1 && (
        <section className="block">
          {open.length ? (
            <div className="nexts">
              {data.projects.map(
                (p, i) =>
                  open.includes(p) && (
                    <label className="f" key={i}>
                      {p.name}
                      <input
                        id={`next-${i}`}
                        type="text"
                        maxLength={1000}
                        value={p.next}
                        onChange={(e) => update((d) => void (d.projects[i].next = e.target.value))}
                        placeholder="e.g. Finish testing with customers"
                      />
                    </label>
                  ),
              )}
            </div>
          ) : (
            <p className="mut">There is no open work in the step before. Go back to add some, or go on.</p>
          )}
        </section>
      )}

      {nav.step === 2 && (
        <section className="block">
          <Entries
            count={data.top.length}
            max={8}
            add="Add another"
            empty="Nothing is in your way today."
            onAdd={() => update((d) => void d.top.push(newTop()))}
          >
            {data.top.map((t, i) => (
              <div className="item" key={i}>
                <label className="f">
                  What is the problem?
                  <input
                    id={`top-${i}`}
                    type="text"
                    maxLength={200}
                    value={t.what}
                    onChange={(e) => update((d) => void (d.top[i].what = e.target.value))}
                    placeholder="e.g. No access to the settlement data"
                  />
                </label>
                <label className="f">
                  What does it hold up?
                  <input
                    type="text"
                    maxLength={1000}
                    value={t.why}
                    onChange={(e) => update((d) => void (d.top[i].why = e.target.value))}
                    placeholder="e.g. The settlement report can't start without it"
                  />
                </label>
                <Choice
                  label="How bad is it?"
                  name={`kind-${i}`}
                  value={t.kind ?? ""}
                  options={KINDS}
                  show={{ Blocker: "Blocker, the work has stopped", Challenge: "Challenge, the work goes on" }}
                  onChange={(v) => update((d) => void (d.top[i].kind = v))}
                />
                <div className="pair">
                  <Choice
                    label="What do you need from the CEO?"
                    name={`need-${i}`}
                    value={t.need}
                    options={NEEDS}
                    show={{ Decision: "A decision", Help: "Help", Information: "Nothing, only to know" }}
                    onChange={(v) => update((d) => void (d.top[i].need = v))}
                  />
                  <label className="f">
                    Needed by (optional)
                    <input type="date" value={t.due} onChange={(e) => update((d) => void (d.top[i].due = e.target.value))} />
                  </label>
                </div>
                <div className="foot2">
                  {t.since && t.since < day && <span className="note">Waiting since {fmtDate(t.since)}. Remove it when it is solved.</span>}
                  <button type="button" className="text del" onClick={() => update((d) => void d.top.splice(i, 1))}>
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </Entries>
        </section>
      )}

      {nav.step === 3 && (
        <>
          <section className="block">
            {!data.numbers.length && <p className="mut">Your team has no numbers yet. The PMO adds them on your sheet in the department workbook.</p>}
            <div className="figures">
              {data.numbers.map((m, i) => (
                <div key={m.name}>
                  <div>
                    <h2>{m.name}</h2>
                    <p className="note">{m.meaning}</p>
                  </div>
                  <Figure
                    label={i ? "Today" : "Today, your main goal"}
                    id={`now-${i}`}
                    unit={m.unit}
                    value={typed[i].now}
                    onChange={(now) => type(i, { now })}
                    hint={m.before === null ? "" : `Last time ${showNumber(m.before, m.unit)}`}
                  />
                  <Figure
                    label="Target"
                    id={`target-${i}`}
                    unit={m.unit}
                    value={typed[i].target}
                    onChange={(target) => type(i, { target })}
                    hint={m.better === "Lower" ? "Lower is better" : ""}
                  />
                </div>
              ))}
            </div>
          </section>
          <section className="block">
            <h2>Anything else that is good to know?</h2>
            <Entries
              count={data.notes.length}
              max={10}
              add="Add a note"
              empty="A win, a risk, a coming date or a report for the regulator. Leave it empty if there is nothing."
              onAdd={() => update((d) => void d.notes.push({ what: "", details: "", type: "Win", who: userName, date: "" }))}
            >
              {data.notes.map((n, i) => (
                <div className="item" key={i}>
                  <Choice
                    label="What kind of note is it?"
                    name={`type-${i}`}
                    value={n.type}
                    options={NOTE_TYPES}
                    onChange={(v) => update((d) => void (d.notes[i].type = v))}
                  />
                  <div className="cols two">
                    <label className="f">
                      What is it?
                      <input
                        id={`note-${i}`}
                        type="text"
                        maxLength={200}
                        value={n.what}
                        onChange={(e) => update((d) => void (d.notes[i].what = e.target.value))}
                      />
                    </label>
                    <label className="f">
                      Date (optional)
                      <input type="date" value={n.date} onChange={(e) => update((d) => void (d.notes[i].date = e.target.value))} />
                    </label>
                  </div>
                  <label className="f">
                    Details (optional)
                    <input type="text" maxLength={1000} value={n.details} onChange={(e) => update((d) => void (d.notes[i].details = e.target.value))} />
                  </label>
                  <button type="button" className="text del" onClick={() => update((d) => void d.notes.splice(i, 1))}>
                    Remove
                  </button>
                </div>
              ))}
            </Entries>
          </section>
        </>
      )}

      {nav.step === LAST && (
        <>
          <Check title="Now" onChange={() => nav.go(0)}>
            <Sum
              rows={data.projects
                .filter(some.project)
                .map((p) => ({ name: p.name, lines: [], side: <Status k={p.status} />, date: p.due && `Due ${fmtDate(p.due)}` }))}
            />
          </Check>
          <Check title="Next" onChange={() => nav.go(1)}>
            <Sum rows={open.map((p) => ({ name: p.next, lines: [p.name] }))} />
          </Check>
          <Check title="Challenges" onChange={() => nav.go(2)}>
            <Sum
              rows={data.top
                .filter(some.top)
                .map((t) => ({ name: t.what, lines: [t.why, NEED_TEXT[t.need]], side: t.kind && <Tag>{t.kind}</Tag>, date: t.due && `Due ${fmtDate(t.due)}` }))}
            />
          </Check>
          <Check title="Numbers" onChange={() => nav.go(3)}>
            <Sum
              rows={numbers.map((m) => ({
                name: m.name,
                lines: [
                  m.now === null
                    ? "No number today"
                    : `${showNumber(m.now, m.unit)}${m.target === null ? ", no target" : ` of ${showNumber(m.target, m.unit)}`}`,
                ],
                side: m.health && <Tag>{m.health}</Tag>,
              }))}
            />
          </Check>
          <Check title="Good to know" onChange={() => nav.go(3)}>
            <Sum
              rows={data.notes
                .filter(some.note)
                .map((n) => ({ name: n.what, lines: [n.details], side: n.type && <Tag>{n.type}</Tag>, date: n.date && fmtDate(n.date) }))}
            />
          </Check>
        </>
      )}
    </Steps>
  );
}

function Figure({
  label,
  id,
  unit,
  value,
  hint,
  onChange,
}: {
  label: string;
  id: string;
  unit: string;
  value: string;
  hint: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="figure">
      <label className="f" htmlFor={id}>
        {label}
      </label>
      <span>
        <input id={id} type="text" inputMode="decimal" autoComplete="off" maxLength={30} value={value} onChange={(e) => onChange(e.target.value)} />
        <span>{unit}</span>
      </span>
      {hint && <small className="note">{hint}</small>}
    </div>
  );
}
