"use client";
import { useState } from "react";
import { CHALLENGE_KIND, STATUS, normalizeWeek, type DraftWeek, type ExtractResult, type ReportDTO, type WeekContent } from "@/lib/report";
import { fmtDate, lastWeek, monday, parseDate, weekLabel, weekName, weekOf, ymd } from "@/lib/weeks";
import Steps, { Check, Choice, Entries, Sum, useDraft, useStep, type Problem } from "./Steps";
import { plural, Status } from "./ui";

type Me = { name: string; jobTitle: string; department: string; section: string };

const newUpdate = (): WeekContent["accomplishments"][number] => ({
  project: "",
  summary: "",
  items: [],
  status: "in_progress",
  metrics: [],
  targetDate: "",
  previousTarget: "",
  high: false,
});
const newPlan = (): WeekContent["plan"][number] => ({ project: "", items: [], due: "", high: false });
// One empty entry each, so there is something to type in at once. Empty ones are left out when it is sent.
const blankWeek = (): DraftWeek => ({
  week: lastWeek(),
  source: "",
  weekNo: "",
  accomplishments: [newUpdate()],
  challenges: [],
  plan: [newPlan()],
  personal: "",
});
const lines = (v: string) =>
  v
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
const filled = {
  update: (a: WeekContent["accomplishments"][number]) => !!(a.project.trim() || a.summary.trim() || a.items.length || a.metrics.length || a.targetDate),
  plan: (p: WeekContent["plan"][number]) => !!(p.project.trim() || p.items.length || p.due),
  ask: (c: WeekContent["challenges"][number]) => !!(c.title.trim() || c.detail.trim()),
};

const NAMES = ["Week", "Your work", "Next", "Help", "Review"];
const LAST = NAMES.length - 1;

export default function Submit({
  userId,
  me,
  mine,
  aiEnabled,
  aiName,
  editWeek,
  both,
}: {
  userId: string;
  /** From the People list in Excel or the Admin page */
  me: Me;
  mine: ReportDTO[];
  aiEnabled: boolean;
  aiName: string;
  editWeek?: string;
  /** This person also sends a daily team report */
  both: boolean;
}) {
  const editing = editWeek ? mine.find((r) => r.week === editWeek) : undefined;
  const nav = useStep(NAMES.length, editing ? LAST : 0);
  const [list, setList] = useState<DraftWeek[]>(() => [editing ? { ...normalizeWeek(editing), week: editing.week, source: editing.source } : blankWeek()]);
  const [cur, setCur] = useState(0);
  const [uploadId, setUploadId] = useState<string | null>(null);
  const [found, setFound] = useState<{ result: ExtractResult; source: string; pick: boolean[] } | null>(null);
  const [status, setStatus] = useState<{ text: string; err?: boolean }>({ text: "" });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [paste, setPaste] = useState("");
  const savedWeeks = new Set(mine.map((r) => r.week));
  const draft = useDraft(`weekly:${userId}:${editing?.week ?? "new"}`, { list, uploadId }, nav.step, (d, step) => {
    setList(d.list);
    setUploadId(d.uploadId);
    nav.go(step, true);
  });

  async function read(body: FormData, label: string) {
    setFound(null);
    setBusy(true);
    setStatus({ text: `Reading ${label}…${aiEnabled ? " This can take up to a minute." : ""}` });
    try {
      const res = await fetch("/api/extract", { method: "POST", body });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "Couldn't read that update.");
      const result = j.result as ExtractResult;
      setUploadId(j.uploadId);
      if (result.weeks.length > 1) {
        setFound({ result, source: j.source, pick: result.weeks.map((_, i) => i === 0) });
        setStatus({ text: `This file has ${result.weeks.length} weeks. Choose which to save.` });
      } else applyWeeks(result, j.source, [0]);
    } catch (e) {
      setStatus({ text: (e as Error).message, err: true });
    } finally {
      setBusy(false);
    }
  }

  function applyWeeks(result: ExtractResult, source: string, idx: number[]) {
    const ws: DraftWeek[] = idx.map((i) => {
      const w = result.weeks[i];
      return { ...normalizeWeek(w), week: (w.periodStart && weekOf(w.periodStart)) || lastWeek(), source };
    });
    ws.sort((a, b) => b.week.localeCompare(a.week));
    setList(ws);
    setCur(0);
    setFound(null);
    nav.go(LAST);
    const n = ws.reduce((s, w) => s + w.accomplishments.length, 0);
    setStatus({
      text: `Read ${plural(ws.length, "week")} with ${plural(n, "update item")}. Check everything, then submit.`,
    });
  }

  function onFile(f: File | undefined) {
    if (!f) return;
    const fd = new FormData();
    fd.set("file", f);
    read(fd, f.name);
  }

  const W = list[cur] ?? list[0];
  const update = (fn: (w: DraftWeek) => void) =>
    setList((l) => {
      const copy = structuredClone(l);
      fn(copy[cur]);
      return copy;
    });

  function check(step: number): Problem {
    if (step === 0) {
      if (busy) return { text: "Wait until your file has been read." };
      if (found) return { text: "Choose which weeks to use first." };
      if (!me.department) return { text: "Your department is missing. Ask the PMO to add you to the People list in Excel." };
      if (new Set(list.map((w) => w.week)).size !== list.length) return { text: "Two weeks have the same date. Change one of them.", id: "week" };
    }
    // Every week in the file is checked, and the first one with a problem is opened
    for (const [k, w] of list.entries()) {
      const at = (text: string, id: string) => (setCur(k), { text, id });
      if (step === 1) {
        const i = w.accomplishments.findIndex((a) => filled.update(a) && !a.project.trim());
        if (i >= 0) return at("Add the name of the project.", `work-${i}`);
      }
      if (step === 2) {
        const i = w.plan.findIndex((p) => filled.plan(p) && !p.project.trim());
        if (i >= 0) return at("Add the name of the project.", `plan-${i}`);
        if (!w.accomplishments.some(filled.update) && !w.plan.some(filled.plan))
          return at("Add at least one thing you worked on or plan to do.", w.plan.length ? "plan-0" : "");
      }
      if (step === 3) {
        const i = w.challenges.findIndex((c) => filled.ask(c) && !c.title.trim());
        if (i >= 0) return at("Say in a few words what you need.", `help-${i}`);
      }
    }
    return null;
  }

  async function save() {
    setSaving(true);
    setError("");
    try {
      const weeks = list.map((w) => ({
        ...w,
        accomplishments: w.accomplishments.filter(filled.update),
        plan: w.plan.filter(filled.plan),
        challenges: w.challenges.filter(filled.ask),
      }));
      const res = await fetch("/api/reports", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ weeks, uploadId }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      draft.clear();
      // A full page load: push and refresh together can leave the form stuck when the server is slow.
      window.location.assign(`/reports?week=${list[0].week}`);
    } catch (e) {
      setSaving(false);
      setError("Could not submit: " + ((e as Error).message || "error"));
    }
  }

  const many = list.length > 1;
  const replaces = !editing && savedWeeks.has(W.week);
  const key = (i: number) => `${cur}-${i}-${W.accomplishments.length}-${W.plan.length}-${W.challenges.length}`;

  return (
    <Steps
      names={NAMES}
      titles={[
        "Which week is this report for?",
        "What did you work on?",
        "What are your priorities now?",
        "Do you need help with anything?",
        "Check your report",
      ]}
      nav={nav}
      both={both ? "weekly" : undefined}
      lead={
        [
          "Five short steps. You can check everything before you submit it.",
          "Add each project you worked on that week.",
          "Add what you will work on next.",
          "Blockers, risks and support you need. Skip this step if there is nothing.",
          editing ? "Change what you need, then submit. The new version replaces the old one." : "Your manager sees the report as soon as you submit it.",
        ][nav.step]
      }
      check={check}
      send={save}
      sendLabel={editing ? "Submit changes" : many ? `Submit ${list.length} weeks` : "Submit report"}
      sending={saving}
      sendError={error}
      draft={draft}
      over={
        many && (
          <div className="wtabs" role="group" aria-label="Weeks">
            {list.map((w, i) => (
              <button type="button" key={i} aria-pressed={i === cur} onClick={() => setCur(i)}>
                {weekName(w.week)}
              </button>
            ))}
          </div>
        )
      }
    >
      {nav.step === 0 && (
        <>
          <section className="block">
            <h2>Week</h2>
            <div className="fgrid">
              <label className="f">
                Any day in the week you report on
                <input
                  id="week"
                  type="date"
                  value={W.week}
                  onChange={(e) => {
                    const d = parseDate(e.target.value);
                    if (d) update((w) => void (w.week = ymd(monday(d))));
                  }}
                />
              </label>
            </div>
            <p className="note">
              Your report is for <b>{weekName(W.week)}</b> ({weekLabel(W.week)}).
            </p>
            {replaces && (
              <p className="banner warn">
                You already sent a report for this week. A new one replaces it. <a href={`/submit?edit=${W.week}`}>Change the one you sent</a>
              </p>
            )}
          </section>
          <section className="block">
            <h2>Your details</h2>
            <dl className="me">
              {[
                ["Name", me.name],
                ["Job title", me.jobTitle],
                ["Department", [me.department, me.section].filter(Boolean).join(", ")],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v || <span className="err">Missing</span>}</dd>
                </div>
              ))}
            </dl>
            <p className="note">These come from the People list. Ask the PMO if something is wrong.</p>
          </section>
          {!editing && (
            <section className="block fill">
              <details open={!!found || busy || undefined}>
                <summary>Do you already have the report as a file?</summary>
                <p className="note">
                  {aiEnabled ? "Choose a Word or PDF file, or a photo of a printed page." : "Choose a Word, PDF or text file in the team format."} It fills in
                  the steps for you to check.
                </p>
                <input
                  type="file"
                  aria-label="Report file"
                  disabled={busy}
                  accept={aiEnabled ? ".pdf,.docx,.txt,.md,image/jpeg,image/png,image/webp,image/gif" : ".pdf,.docx,.txt,.md"}
                  onChange={(e) => (onFile(e.target.files?.[0]), (e.target.value = ""))}
                />
                <label className="f">
                  Or paste the text
                  <textarea rows={3} value={paste} onChange={(e) => setPaste(e.target.value)} />
                </label>
                {paste.trim() && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      const fd = new FormData();
                      fd.set("text", paste);
                      read(fd, "your text");
                    }}
                  >
                    Fill in the steps
                  </button>
                )}
                {found && (
                  <div>
                    <h3>Weeks found in {found.source}</h3>
                    <div className="weeks">
                      {found.result.weeks.map((w, i) => {
                        const k = w.periodStart ? weekOf(w.periodStart) : null;
                        return (
                          <label key={i}>
                            <input
                              type="checkbox"
                              checked={found.pick[i]}
                              onChange={(e) => setFound({ ...found, pick: found.pick.map((v, j) => (j === i ? e.target.checked : v)) })}
                            />
                            {k ? `${weekName(k)} (${weekLabel(k)})` : w.title || `Report ${i + 1}`}
                            {k && savedWeeks.has(k) && <span className="note">Replaces the one you sent</span>}
                          </label>
                        );
                      })}
                    </div>
                    <div className="row">
                      <button
                        type="button"
                        className="pri"
                        disabled={!found.pick.some(Boolean)}
                        onClick={() =>
                          applyWeeks(
                            found.result,
                            found.source,
                            found.pick.flatMap((v, i) => (v ? [i] : [])),
                          )
                        }
                      >
                        Use selected weeks
                      </button>
                      <button type="button" className="text" onClick={() => setFound({ ...found, pick: found.pick.map(() => true) })}>
                        Tick all
                      </button>
                      <button type="button" className="text" onClick={() => (setFound(null), setStatus({ text: "" }))}>
                        Don&apos;t use this file
                      </button>
                    </div>
                  </div>
                )}
              </details>
              <p className={status.err ? "err" : "note"} aria-live="polite">
                {status.text}
              </p>
            </section>
          )}
        </>
      )}

      {nav.step === 1 && (
        <section className="block">
          <Entries
            count={W.accomplishments.length}
            add="Add another project"
            empty="Nothing added. That is fine if you only have priorities to report."
            onAdd={() => update((w) => void w.accomplishments.push(newUpdate()))}
          >
            {W.accomplishments.map((a, i) => (
              <div className="item" key={key(i)}>
                <div className="cols two">
                  <label className="f">
                    Project or product
                    <input
                      id={`work-${i}`}
                      type="text"
                      value={a.project}
                      onChange={(e) => update((w) => void (w.accomplishments[i].project = e.target.value))}
                    />
                  </label>
                  <label className="f">
                    Status
                    <select value={a.status} onChange={(e) => update((w) => void (w.accomplishments[i].status = e.target.value as typeof a.status))}>
                      {Object.entries(STATUS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v[0]}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <label className="f">
                  What happened
                  <textarea rows={2} value={a.summary} onChange={(e) => update((w) => void (w.accomplishments[i].summary = e.target.value))} />
                </label>
                <label className="tick">
                  <input type="checkbox" checked={a.high} onChange={(e) => update((w) => void (w.accomplishments[i].high = e.target.checked))} />
                  High priority
                </label>
                <details className="extra" open={!!(a.targetDate || a.items.length || a.metrics.length) || undefined}>
                  <summary>Target date, more points and test rates</summary>
                  <div>
                    <label className="f">
                      Target date
                      <input type="date" value={a.targetDate} onChange={(e) => update((w) => void (w.accomplishments[i].targetDate = e.target.value))} />
                    </label>
                    <ListArea label="More points, one per line" value={a.items} onChange={(v) => update((w) => void (w.accomplishments[i].items = v))} />
                    <MetricsInput value={a.metrics} onChange={(v) => update((w) => void (w.accomplishments[i].metrics = v))} />
                  </div>
                </details>
                <button type="button" className="text del" onClick={() => update((w) => void w.accomplishments.splice(i, 1))}>
                  Remove
                </button>
              </div>
            ))}
          </Entries>
        </section>
      )}

      {nav.step === 2 && (
        <section className="block">
          <Entries count={W.plan.length} add="Add another priority" empty="No priorities added." onAdd={() => update((w) => void w.plan.push(newPlan()))}>
            {W.plan.map((p, i) => (
              <div className="item" key={key(i)}>
                <div className="cols two">
                  <label className="f">
                    Project or product
                    <input id={`plan-${i}`} type="text" value={p.project} onChange={(e) => update((w) => void (w.plan[i].project = e.target.value))} />
                  </label>
                  <label className="f">
                    Due date (optional)
                    <input type="date" value={p.due} onChange={(e) => update((w) => void (w.plan[i].due = e.target.value))} />
                  </label>
                </div>
                <ListArea label="What should be done, one point per line" value={p.items} onChange={(v) => update((w) => void (w.plan[i].items = v))} />
                <label className="tick">
                  <input type="checkbox" checked={p.high} onChange={(e) => update((w) => void (w.plan[i].high = e.target.checked))} />
                  High priority
                </label>
                <button type="button" className="text del" onClick={() => update((w) => void w.plan.splice(i, 1))}>
                  Remove
                </button>
              </div>
            ))}
          </Entries>
        </section>
      )}

      {nav.step === 3 && (
        <section className="block">
          <Entries
            count={W.challenges.length}
            add="Add something you need"
            empty="Nothing added."
            onAdd={() => update((w) => void w.challenges.push({ title: "", detail: "", kind: "support" }))}
          >
            {W.challenges.map((c, i) => (
              <div className="item" key={key(i)}>
                <Choice
                  label="What is it?"
                  name={`kind-${i}`}
                  value={CHALLENGE_KIND[c.kind]}
                  options={Object.values(CHALLENGE_KIND)}
                  onChange={(v) =>
                    update((w) => void (w.challenges[i].kind = (Object.keys(CHALLENGE_KIND) as (typeof c.kind)[]).find((k) => CHALLENGE_KIND[k] === v)!))
                  }
                />
                <label className="f">
                  What you need or worry about
                  <input id={`help-${i}`} type="text" value={c.title} onChange={(e) => update((w) => void (w.challenges[i].title = e.target.value))} />
                </label>
                <label className="f">
                  Details (optional)
                  <textarea rows={2} value={c.detail} onChange={(e) => update((w) => void (w.challenges[i].detail = e.target.value))} />
                </label>
                <button type="button" className="text del" onClick={() => update((w) => void w.challenges.splice(i, 1))}>
                  Remove
                </button>
              </div>
            ))}
          </Entries>
          <label className="f own">
            Personal (optional, your manager sees this)
            <textarea rows={2} value={W.personal} onChange={(e) => update((w) => void (w.personal = e.target.value))} placeholder="e.g. Annual leave request" />
          </label>
        </section>
      )}

      {nav.step === LAST && (
        <>
          {status.text && !status.err && <p className="banner">{status.text}</p>}
          <Check title="Week and details" onChange={() => nav.go(0)}>
            <p>
              <b>{weekName(W.week)}</b> ({weekLabel(W.week)})
            </p>
            <p className="mut">{[me.name, me.jobTitle, me.department, me.section].filter(Boolean).join(", ")}</p>
            {replaces && <p className="banner warn">This replaces the report you already sent for this week.</p>}
          </Check>
          <Check title="What you worked on" onChange={() => nav.go(1)}>
            <Sum
              rows={W.accomplishments.filter(filled.update).map((a) => ({
                name: a.project,
                high: a.high,
                lines: [a.summary, ...a.items, a.metrics.map((m) => `${m.label}: ${m.value}`).join(", ")],
                side: <Status k={a.status} />,
                date: a.targetDate && `Target ${fmtDate(a.targetDate)}`,
              }))}
            />
          </Check>
          <Check title="Your priorities" onChange={() => nav.go(2)}>
            <Sum rows={W.plan.filter(filled.plan).map((p) => ({ name: p.project, high: p.high, lines: p.items, date: p.due && `Due ${fmtDate(p.due)}` }))} />
          </Check>
          <Check title="Help you need" onChange={() => nav.go(3)}>
            <Sum rows={W.challenges.filter(filled.ask).map((c) => ({ name: c.title, lines: [c.detail], side: CHALLENGE_KIND[c.kind] }))} />
            {W.personal.trim() && (
              <p className="own">
                <span className="mut">Personal: </span>
                {W.personal}
              </p>
            )}
          </Check>
        </>
      )}
    </Steps>
  );
}

/** A textarea editing a list of lines; keeps the raw text while typing. */
function ListArea({ label, value, onChange }: { label: string; value: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState(value.join("\n"));
  return (
    <label className="f">
      {label}
      <textarea
        rows={2}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onChange(lines(e.target.value));
        }}
      />
    </label>
  );
}

function MetricsInput({
  value,
  onChange,
}: {
  value: WeekContent["accomplishments"][number]["metrics"];
  onChange: (v: { label: string; value: string }[]) => void;
}) {
  const [text, setText] = useState(value.map((m) => `${m.label}: ${m.value}`).join("; "));
  return (
    <label className="f">
      Test rates (optional)
      <input
        type="text"
        placeholder="e.g. UAT execution: 95%; UAT pass: 86%"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onChange(
            e.target.value
              .split(";")
              .map((s) => {
                const m = s.split(":");
                return m.length > 1 ? { label: m[0].trim(), value: m.slice(1).join(":").trim() } : null;
              })
              .filter((x): x is { label: string; value: string } => !!x && !!x.label),
          );
        }}
      />
    </label>
  );
}
