"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CHALLENGE_KIND,
  STATUS,
  normalizeWeek,
  type DraftWeek,
  type ExtractResult,
  type ReportDTO,
  type WeekContent,
} from "@/lib/report";
import { lastWeek, monday, parseDate, weekLabel, weekOf, weekShort, ymd } from "@/lib/weeks";

type Dept = { id: string; name: string; sections: string[] };
type Profile = { name: string; jobTitle: string; departmentId: string; section: string };

const blankWeek = (week = lastWeek()): DraftWeek => ({ week, source: "", weekNo: "", accomplishments: [], challenges: [], plan: [], personal: "" });
const lines = (v: string) => v.split("\n").map((s) => s.trim()).filter(Boolean);

export default function Submit({
  departments,
  profile: initialProfile,
  mine,
  aiEnabled,
  aiName,
  editWeek,
}: {
  departments: Dept[];
  profile: Profile;
  mine: ReportDTO[];
  aiEnabled: boolean;
  aiName: string;
  editWeek?: string;
}) {
  const router = useRouter();
  const editing = editWeek ? mine.find((r) => r.week === editWeek) : undefined;
  const [profile, setProfile] = useState<Profile>(initialProfile);
  const [list, setList] = useState<DraftWeek[] | null>(editing ? [{ ...normalizeWeek(editing), week: editing.week, source: editing.source }] : null);
  const [cur, setCur] = useState(0);
  const [uploadId, setUploadId] = useState<string | null>(null);
  const [found, setFound] = useState<{ result: ExtractResult; source: string; pick: boolean[] } | null>(null);
  const [step, setStep] = useState(editing ? 4 : 0);
  const [status, setStatus] = useState<{ text: string; err?: boolean }>({ text: "" });
  const [saving, setSaving] = useState(false);
  const [over, setOver] = useState(false);
  const [paste, setPaste] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const savedWeeks = new Set(mine.map((r) => r.week));

  async function read(body: FormData, label: string) {
    setStep(1);
    setFound(null);
    setList(null);
    setStatus({ text: `Reading ${label}…${aiEnabled ? " This can take up to a minute." : ""}` });
    setStep(3);
    try {
      const res = await fetch("/api/extract", { method: "POST", body });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "Couldn't read that update.");
      const result = j.result as ExtractResult;
      setUploadId(j.uploadId);
      // Fill in profile fields the person hasn't set yet.
      setProfile((p) => {
        const d =
          !p.departmentId && result.department
            ? departments.find(
                (x) =>
                  x.name.toLowerCase() === result.department!.toLowerCase() ||
                  result.department!.toLowerCase().includes(x.name.toLowerCase()) ||
                  x.name.toLowerCase().includes(result.department!.toLowerCase()),
              )
            : undefined;
        return {
          name: p.name || result.author || "",
          jobTitle: p.jobTitle || result.jobTitle || "",
          departmentId: p.departmentId || d?.id || "",
          section: p.section || (d && result.section && d.sections.includes(result.section) ? result.section : ""),
        };
      });
      if (result.weeks.length > 1) {
        setFound({ result, source: j.source, pick: result.weeks.map((_, i) => i === 0) });
        setStep(2);
        setStatus({ text: `This file has ${result.weeks.length} weeks. Choose which to save.` });
      } else applyWeeks(result, j.source, [0]);
    } catch (e) {
      setStep(0);
      setStatus({ text: (e as Error).message, err: true });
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
    setStep(4);
    const n = ws.reduce((s, w) => s + w.accomplishments.length, 0);
    setStatus({
      text: `Read ${ws.length} week${ws.length === 1 ? "" : "s"} with ${n} update item${n === 1 ? "" : "s"}. Check your details and each week below, then save.`,
    });
  }

  function onFile(f: File | undefined) {
    if (!f) return;
    const fd = new FormData();
    fd.set("file", f);
    read(fd, f.name);
  }

  const W = list?.[cur];
  const update = (fn: (w: DraftWeek) => void) =>
    setList((l) => {
      if (!l) return l;
      const copy = structuredClone(l);
      fn(copy[cur]);
      return copy;
    });
  const dept = departments.find((d) => d.id === profile.departmentId);

  async function save() {
    if (!list) return;
    if (!profile.departmentId) return setStatus({ text: "Choose your department so your manager can find your update.", err: true });
    const keys = list.map((w) => w.week);
    if (new Set(keys).size !== keys.length) return setStatus({ text: "Two tabs are set to the same week. Change one week date.", err: true });
    if (list.every((w) => !w.accomplishments.length && !w.plan.length)) return setStatus({ text: "Add at least one update item or priority.", err: true });
    setSaving(true);
    setStatus({ text: "Saving…" });
    try {
      const res = await fetch("/api/reports", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ profile, weeks: list, uploadId }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      setStep(5);
      router.push(`/reports?week=${list[0].week}`);
      router.refresh();
    } catch (e) {
      setSaving(false);
      setStatus({ text: "Could not save: " + ((e as Error).message || "error"), err: true });
    }
  }

  return (
    <>
      <div className="head">
        <div>
          <h1>{editing ? "Edit your weekly update" : "Submit your weekly status update"}</h1>
          <p className="sub">
            Upload your Weekly Status Update. The app reads each week in it and fills in the form under your job title and department for you to check.
          </p>
        </div>
      </div>
      {!aiEnabled && (
        <p className="banner">
          No AI reader is set up on this server yet, so the built-in reader is used. It handles Word and PDF files in the team Weekly Status Update format.
          Photos and scans need the AI reader.
        </p>
      )}
      <label
        className={"drop" + (over ? " over" : "")}
        onDragEnter={(e) => (e.preventDefault(), setOver(true))}
        onDragOver={(e) => (e.preventDefault(), setOver(true))}
        onDragLeave={(e) => (e.preventDefault(), setOver(false))}
        onDrop={(e) => (e.preventDefault(), setOver(false), onFile(e.dataTransfer.files[0]))}
      >
        <b>Drop your weekly update here, or click to choose</b>
        <br />
        <span className="mut">{aiEnabled ? `Word (.docx), PDF, text, or a photo of a printed page. Read by ${aiName}.` : "Word (.docx) or PDF in the team format, or text"}</span>
        <input
          ref={fileRef}
          type="file"
          hidden
          accept={aiEnabled ? ".pdf,.docx,.txt,.md,image/jpeg,image/png,image/webp,image/gif" : ".pdf,.docx,.txt,.md"}
          onChange={(e) => (onFile(e.target.files?.[0]), (e.target.value = ""))}
        />
      </label>
      <details style={{ marginTop: 12 }}>
        <summary className="mut" style={{ cursor: "pointer" }}>
          Or paste the text, or dictated notes
        </summary>
        <textarea
          rows={7}
          value={paste}
          onChange={(e) => setPaste(e.target.value)}
          placeholder="Weekly Updates: Week 6/Dec 14 (Dec 7 – Dec 13, 2026)…"
          style={{ marginTop: 10 }}
        />
        <div className="row" style={{ marginTop: 8 }}>
          <button
            className="pri"
            onClick={() => {
              if (!paste.trim()) return;
              const fd = new FormData();
              fd.set("text", paste);
              read(fd, "your text");
            }}
          >
            Read this text
          </button>
          {!list && (
            <button className="ghost" onClick={() => (setList([blankWeek()]), setCur(0), setStep(4), setStatus({ text: "" }))}>
              Fill in the form by hand
            </button>
          )}
        </div>
      </details>
      <div className="steps">
        {["Upload", "Pick weeks", "Reading", "Check and edit", "Save"].map((s, i) => (
          <span key={s} className={i + 1 <= step ? "on" : ""}>
            {i + 1} {s}
          </span>
        ))}
      </div>
      <p className={status.err ? "err" : "note"} aria-live="polite">
        {status.text}
      </p>

      {found && (
        <div className="panel tint" style={{ marginTop: 14 }}>
          <h2 style={{ marginBottom: 4 }}>Weeks found in {found.source}</h2>
          <p className="note" style={{ margin: 0 }}>
            The newest week is ticked. Tick more to import your history too.
          </p>
          <div className="weeks">
            {found.result.weeks.map((w, i) => {
              const key = w.periodStart ? weekOf(w.periodStart) : null;
              return (
                <label key={i}>
                  <input
                    type="checkbox"
                    checked={found.pick[i]}
                    onChange={(e) => setFound({ ...found, pick: found.pick.map((v, j) => (j === i ? e.target.checked : v)) })}
                  />
                  {w.title || (key ? weekLabel(key) : `Week ${i + 1}`)}
                  {key && savedWeeks.has(key) && <span className="note"> · replaces your saved week</span>}
                </label>
              );
            })}
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <button
              className="pri"
              onClick={() => {
                const idx = found.pick.flatMap((v, i) => (v ? [i] : []));
                if (idx.length) applyWeeks(found.result, found.source, idx);
              }}
            >
              Use selected weeks
            </button>
            <button className="ghost" onClick={() => setFound({ ...found, pick: found.pick.map(() => true) })}>
              Tick all
            </button>
          </div>
        </div>
      )}

      {list && W && (
        <div className="form">
          <div className="panel tint">
            <h2>Your details</h2>
            <div className="fgrid">
              <label className="f">
                Name
                <input type="text" value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} placeholder="Shown on your updates" />
              </label>
              <label className="f">
                Job title
                <input type="text" value={profile.jobTitle} onChange={(e) => setProfile({ ...profile, jobTitle: e.target.value })} placeholder="e.g. Product Manager" />
              </label>
              <label className="f">
                Department
                <select value={profile.departmentId} onChange={(e) => setProfile({ ...profile, departmentId: e.target.value, section: "" })}>
                  <option value="">Choose…</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </label>
              {dept && dept.sections.length > 0 && (
                <label className="f">
                  Section
                  <select value={profile.section} onChange={(e) => setProfile({ ...profile, section: e.target.value })}>
                    <option value="">None</option>
                    {dept.sections.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <p className="note" style={{ margin: "8px 0 0" }}>
              {departments.length
                ? "Your manager's dashboard groups and filters updates by department and section. Ask the PMO if your department is missing."
                : "No departments have been set up yet. Ask the PMO (an admin) to add them on the Admin page."}
            </p>
          </div>

          {list.length > 1 && (
            <div className="wtabs" role="tablist">
              {list.map((w, i) => (
                <button key={i} className={i === cur ? "on" : ""} onClick={() => setCur(i)}>
                  {(w.weekNo ? w.weekNo + " · " : "") + weekShort(w.week)}
                </button>
              ))}
            </div>
          )}

          <div className="panel">
            <div className="fgrid">
              <label className="f">
                Week reported on (any day in it)
                <input
                  type="date"
                  value={W.week}
                  onChange={(e) => {
                    const d = parseDate(e.target.value);
                    if (d) update((w) => void (w.week = ymd(monday(d))));
                  }}
                />
              </label>
              <label className="f">
                Week number (optional)
                <input type="text" value={W.weekNo} onChange={(e) => update((w) => void (w.weekNo = e.target.value))} placeholder="e.g. Week 6" />
              </label>
            </div>
            <p className="note" style={{ margin: "8px 0 0" }}>
              Saved as the week of <b>{weekLabel(W.week)}</b>.{" "}
              {savedWeeks.has(W.week) ? "You already saved this week; saving again replaces it." : "Saving the same week again replaces it."}
            </p>
          </div>

          <Section title="1. Last week update" add="Add project" onAdd={() => update((w) => void w.accomplishments.push({ project: "", summary: "", items: [], status: "in_progress", metrics: [], targetDate: "", previousTarget: "" }))}>
            {W.accomplishments.map((a, i) => (
              <div className="item" key={`${cur}-${i}-${W.accomplishments.length}-${W.plan.length}-${W.challenges.length}`}>
                <div className="two">
                  <input type="text" aria-label="Project" placeholder="Project/Product" value={a.project} onChange={(e) => update((w) => void (w.accomplishments[i].project = e.target.value))} />
                  <select aria-label="Status" value={a.status} onChange={(e) => update((w) => void (w.accomplishments[i].status = e.target.value as typeof a.status))}>
                    {Object.entries(STATUS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v[0]}
                      </option>
                    ))}
                  </select>
                  <input type="date" aria-label="Target or go-live date" title="Target or go-live date" value={a.targetDate} onChange={(e) => update((w) => void (w.accomplishments[i].targetDate = e.target.value))} />
                </div>
                <textarea rows={2} aria-label="Summary" placeholder="What happened" value={a.summary} onChange={(e) => update((w) => void (w.accomplishments[i].summary = e.target.value))} />
                <ListArea label="Sub-points" placeholder="Sub-points, one per line (optional)" value={a.items} onChange={(v) => update((w) => void (w.accomplishments[i].items = v))} />
                <MetricsInput value={a.metrics} onChange={(v) => update((w) => void (w.accomplishments[i].metrics = v))} />
                <div>
                  <button className="del" onClick={() => update((w) => void w.accomplishments.splice(i, 1))}>
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </Section>

          <Section title="2. This week's priorities" add="Add row" onAdd={() => update((w) => void w.plan.push({ project: "", items: [], due: "" }))}>
            {W.plan.map((p, i) => (
              <div className="item" key={`${cur}-${i}-${W.accomplishments.length}-${W.plan.length}-${W.challenges.length}`}>
                <div className="two" style={{ gridTemplateColumns: "minmax(0,1fr) 10em" }}>
                  <input type="text" aria-label="Project" placeholder="Project/Product" value={p.project} onChange={(e) => update((w) => void (w.plan[i].project = e.target.value))} />
                  <input type="date" aria-label="Due date" title="Due date" value={p.due} onChange={(e) => update((w) => void (w.plan[i].due = e.target.value))} />
                </div>
                <ListArea label="Deliverables" placeholder="Expected outcomes or key deliverables, one per line" value={p.items} onChange={(v) => update((w) => void (w.plan[i].items = v))} />
                <div>
                  <button className="del" onClick={() => update((w) => void w.plan.splice(i, 1))}>
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </Section>

          <Section title="Support, escalations and risks" add="Add item" onAdd={() => update((w) => void w.challenges.push({ title: "", detail: "", kind: "support" }))} empty="None.">
            {W.challenges.map((c, i) => (
              <div className="item" key={`${cur}-${i}-${W.accomplishments.length}-${W.plan.length}-${W.challenges.length}`}>
                <div className="two" style={{ gridTemplateColumns: "minmax(0,1fr) 13em" }}>
                  <input type="text" aria-label="Title" placeholder="Title" value={c.title} onChange={(e) => update((w) => void (w.challenges[i].title = e.target.value))} />
                  <select aria-label="Type" value={c.kind} onChange={(e) => update((w) => void (w.challenges[i].kind = e.target.value as typeof c.kind))}>
                    {Object.entries(CHALLENGE_KIND).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
                <textarea rows={2} aria-label="Detail" placeholder="Detail" value={c.detail} onChange={(e) => update((w) => void (w.challenges[i].detail = e.target.value))} />
                <div>
                  <button className="del" onClick={() => update((w) => void w.challenges.splice(i, 1))}>
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </Section>

          <label className="f">
            Personal (optional, e.g. leave requests; your manager sees this)
            <textarea rows={2} value={W.personal} onChange={(e) => update((w) => void (w.personal = e.target.value))} placeholder="e.g. Annual leave request" />
          </label>

          <div className="sbar">
            <span className={status.err ? "err" : "note"}>{status.err ? status.text : ""}</span>
            <button
              className="ghost"
              onClick={() => {
                setList(null);
                setStep(0);
                setStatus({ text: "" });
                if (editing) router.push("/reports");
              }}
            >
              Discard
            </button>
            <button className="pri" onClick={save} disabled={saving}>
              Save {list.length > 1 ? `${list.length} weeks` : "update"}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function Section({ title, add, onAdd, children, empty = "None yet." }: { title: string; add: string; onAdd: () => void; children: React.ReactNode[]; empty?: string }) {
  return (
    <div>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h2 style={{ margin: 0 }}>{title}</h2>
        <button onClick={onAdd}>{add}</button>
      </div>
      <div className="form" style={{ marginTop: 10, gap: 10 }}>
        {children.length ? children : <p className="mut">{empty}</p>}
      </div>
    </div>
  );
}

/** A textarea editing a list of lines; keeps the raw text while typing. */
function ListArea({ label, placeholder, value, onChange }: { label: string; placeholder: string; value: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState(value.join("\n"));
  return (
    <textarea
      rows={2}
      aria-label={label}
      placeholder={placeholder}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onChange(lines(e.target.value));
      }}
    />
  );
}

function MetricsInput({ value, onChange }: { value: WeekContent["accomplishments"][number]["metrics"]; onChange: (v: { label: string; value: string }[]) => void }) {
  const [text, setText] = useState(value.map((m) => `${m.label}: ${m.value}`).join("; "));
  return (
    <input
      type="text"
      aria-label="Test rates"
      placeholder="Test rates, e.g. UAT execution: 95%; UAT pass: 86%"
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
  );
}
