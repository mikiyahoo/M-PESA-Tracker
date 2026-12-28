"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CHALLENGE_KIND, STATUS, normalizeWeek, type DraftWeek, type ExtractResult, type ReportDTO, type WeekContent } from "@/lib/report";
import { Icon } from "./ui";
import { lastWeek, monday, parseDate, weekLabel, weekOf, weekShort, ymd } from "@/lib/weeks";

type Dept = { id: string; name: string; sections: string[] };
type Profile = { name: string; jobTitle: string; departmentId: string; section: string };

const blankWeek = (week = lastWeek()): DraftWeek => ({ week, source: "", weekNo: "", accomplishments: [], challenges: [], plan: [], personal: "" });
const lines = (v: string) =>
  v
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);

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
  const [status, setStatus] = useState<{ text: string; err?: boolean }>({ text: "" });
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [paste, setPaste] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const savedWeeks = new Set(mine.map((r) => r.week));

  async function read(body: FormData, label: string) {
    setFound(null);
    setList(null);
    setBusy(true);
    setStatus({ text: `Reading ${label}…${aiEnabled ? " This can take up to a minute." : ""}` });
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
      // A full page load: push and refresh together can leave the form stuck when the server is slow.
      window.location.assign(`/reports?week=${list[0].week}`);
    } catch (e) {
      setSaving(false);
      setStatus({ text: "Could not save: " + ((e as Error).message || "error"), err: true });
    }
  }

  return (
    <>
      <div className="head">
        <div>
          <h1>{editing ? `Edit ${weekLabel(editing.week)}` : "Submit your weekly update"}</h1>
          <p className="lead">
            {editing
              ? "Change what you need, then save. Your manager sees the new version straight away."
              : list
                ? "Check each part against your report, then save."
                : savedWeeks.has(lastWeek())
                  ? `Your update for ${weekLabel(lastWeek())} is in. Uploading the same week again replaces it.`
                  : `Your update for ${weekLabel(lastWeek())} isn't in yet. Upload your Weekly Status Update and the form fills itself.`}
          </p>
        </div>
      </div>
      <label
        className={"drop" + (list || found ? " small" : "") + (over ? " over" : "") + (busy ? " busy" : "")}
        onDragEnter={(e) => (e.preventDefault(), setOver(true))}
        onDragOver={(e) => (e.preventDefault(), setOver(true))}
        onDragLeave={(e) => (e.preventDefault(), setOver(false))}
        onDrop={(e) => (e.preventDefault(), setOver(false), !busy && onFile(e.dataTransfer.files[0]))}
      >
        {!list && !found && (
          <span className="disc">
            <Icon name="upload" />
          </span>
        )}
        <b>{busy ? "Reading your update…" : list || found ? "Use a different file" : "Drop your weekly update here, or click to choose"}</b>
        <span className="note">
          {aiEnabled
            ? "Word, PDF, text, or a photo of a printed page"
            : "Word or PDF in the team format, or text. Photos and scans need an AI reader, which isn't set up yet."}
        </span>
        <input
          ref={fileRef}
          type="file"
          disabled={busy}
          accept={aiEnabled ? ".pdf,.docx,.txt,.md,image/jpeg,image/png,image/webp,image/gif" : ".pdf,.docx,.txt,.md"}
          onChange={(e) => (onFile(e.target.files?.[0]), (e.target.value = ""))}
        />
      </label>
      {!list && !found && !busy && (
        <div className="alt">
          <details>
            <summary>Paste the text or your notes instead</summary>
            <textarea
              rows={8}
              aria-label="Your update"
              value={paste}
              onChange={(e) => setPaste(e.target.value)}
              placeholder="Weekly Updates: Week 6/Dec 14 (Dec 7 – Dec 13, 2026)…"
            />
            <button
              className="pri"
              style={{ marginTop: 10 }}
              disabled={!paste.trim()}
              onClick={() => {
                const fd = new FormData();
                fd.set("text", paste);
                read(fd, "your text");
              }}
            >
              Read this text
            </button>
          </details>
          <div>
            <button className="text" style={{ marginLeft: -8 }} onClick={() => (setList([blankWeek()]), setCur(0), setStatus({ text: "" }))}>
              Fill in the form by hand
            </button>
          </div>
        </div>
      )}
      <p className={"status " + (status.err ? "err" : "note")} aria-live="polite">
        {status.text}
      </p>

      {found && (
        <div className="block">
          <h2>Weeks found in {found.source}</h2>
          <p className="note">The newest week is ticked. Tick more to import your history too.</p>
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
                  {key && savedWeeks.has(key) && <span className="note">Replaces your saved week</span>}
                </label>
              );
            })}
          </div>
          <div className="row">
            <button
              className="pri"
              disabled={!found.pick.some(Boolean)}
              onClick={() => {
                const idx = found.pick.flatMap((v, i) => (v ? [i] : []));
                if (idx.length) applyWeeks(found.result, found.source, idx);
              }}
            >
              Use selected weeks
            </button>
            <button className="text" onClick={() => setFound({ ...found, pick: found.pick.map(() => true) })}>
              Tick all
            </button>
          </div>
        </div>
      )}

      {list && W && (
        <div className="form">
          <section className="block">
            <h2>Your details</h2>
            <div className="fgrid">
              <label className="f">
                Name
                <input
                  type="text"
                  value={profile.name}
                  onChange={(e) => setProfile({ ...profile, name: e.target.value })}
                  placeholder="Shown on your updates"
                />
              </label>
              <label className="f">
                Job title
                <input
                  type="text"
                  value={profile.jobTitle}
                  onChange={(e) => setProfile({ ...profile, jobTitle: e.target.value })}
                  placeholder="e.g. Product Manager"
                />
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
            <p className="note">
              {departments.length
                ? "Your manager's dashboard groups and filters updates by department and section. Ask the PMO if your department is missing."
                : "No departments have been set up yet. Ask the PMO (an admin) to add them on the Admin page."}
            </p>
          </section>

          {list.length > 1 && (
            <div className="wtabs" role="tablist">
              {list.map((w, i) => (
                <button key={i} role="tab" aria-selected={i === cur} onClick={() => setCur(i)}>
                  {(w.weekNo ? w.weekNo + ", " : "") + weekShort(w.week)}
                </button>
              ))}
            </div>
          )}

          <section className="block">
            <h2>Week</h2>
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
            <p className="note">
              Saved as the week of <b>{weekLabel(W.week)}</b>.{" "}
              {savedWeeks.has(W.week) ? "You already saved this week; saving again replaces it." : "Saving the same week again replaces it."}
            </p>
          </section>

          <Section
            title="1. Last week update"
            add="Add project"
            onAdd={() =>
              update(
                (w) =>
                  void w.accomplishments.push({
                    project: "",
                    summary: "",
                    items: [],
                    status: "in_progress",
                    metrics: [],
                    targetDate: "",
                    previousTarget: "",
                    high: false,
                  }),
              )
            }
          >
            {W.accomplishments.map((a, i) => (
              <div className="item" key={`${cur}-${i}-${W.accomplishments.length}-${W.plan.length}-${W.challenges.length}`}>
                <div className="cols">
                  <label className="f">
                    Project or product
                    <input type="text" value={a.project} onChange={(e) => update((w) => void (w.accomplishments[i].project = e.target.value))} />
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
                  <label className="f">
                    Target date
                    <input type="date" value={a.targetDate} onChange={(e) => update((w) => void (w.accomplishments[i].targetDate = e.target.value))} />
                  </label>
                </div>
                <label className="f">
                  What happened
                  <textarea rows={2} value={a.summary} onChange={(e) => update((w) => void (w.accomplishments[i].summary = e.target.value))} />
                </label>
                <ListArea label="More points, one per line (optional)" value={a.items} onChange={(v) => update((w) => void (w.accomplishments[i].items = v))} />
                <label className="tick">
                  <input type="checkbox" checked={a.high} onChange={(e) => update((w) => void (w.accomplishments[i].high = e.target.checked))} />
                  High priority
                </label>
                <div className="foot">
                  <MetricsInput value={a.metrics} onChange={(v) => update((w) => void (w.accomplishments[i].metrics = v))} />
                  <button className="text del" onClick={() => update((w) => void w.accomplishments.splice(i, 1))}>
                    Remove project
                  </button>
                </div>
              </div>
            ))}
          </Section>

          <Section
            title="2. This week's priorities"
            add="Add priority"
            onAdd={() => update((w) => void w.plan.push({ project: "", items: [], due: "", high: false }))}
          >
            {W.plan.map((p, i) => (
              <div className="item" key={`${cur}-${i}-${W.accomplishments.length}-${W.plan.length}-${W.challenges.length}`}>
                <div className="cols two">
                  <label className="f">
                    Project or product
                    <input type="text" value={p.project} onChange={(e) => update((w) => void (w.plan[i].project = e.target.value))} />
                  </label>
                  <label className="f">
                    Due date (optional)
                    <input type="date" value={p.due} onChange={(e) => update((w) => void (w.plan[i].due = e.target.value))} />
                  </label>
                </div>
                <ListArea
                  label="Expected outcomes or key deliverables, one per line"
                  value={p.items}
                  onChange={(v) => update((w) => void (w.plan[i].items = v))}
                />
                <label className="tick">
                  <input type="checkbox" checked={p.high} onChange={(e) => update((w) => void (w.plan[i].high = e.target.checked))} />
                  High priority
                </label>
                <div>
                  <button className="text del" onClick={() => update((w) => void w.plan.splice(i, 1))}>
                    Remove priority
                  </button>
                </div>
              </div>
            ))}
          </Section>

          <Section
            title="Support, escalations and risks"
            add="Add item"
            onAdd={() => update((w) => void w.challenges.push({ title: "", detail: "", kind: "support" }))}
            empty="None."
          >
            {W.challenges.map((c, i) => (
              <div className="item" key={`${cur}-${i}-${W.accomplishments.length}-${W.plan.length}-${W.challenges.length}`}>
                <div className="cols two">
                  <label className="f">
                    What you need or worry about
                    <input type="text" value={c.title} onChange={(e) => update((w) => void (w.challenges[i].title = e.target.value))} />
                  </label>
                  <label className="f">
                    Type
                    <select value={c.kind} onChange={(e) => update((w) => void (w.challenges[i].kind = e.target.value as typeof c.kind))}>
                      {Object.entries(CHALLENGE_KIND).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <label className="f">
                  Details (optional)
                  <textarea rows={2} value={c.detail} onChange={(e) => update((w) => void (w.challenges[i].detail = e.target.value))} />
                </label>
                <div>
                  <button className="text del" onClick={() => update((w) => void w.challenges.splice(i, 1))}>
                    Remove item
                  </button>
                </div>
              </div>
            ))}
          </Section>

          <label className="f block">
            Personal (optional, your manager sees this)
            <textarea rows={2} value={W.personal} onChange={(e) => update((w) => void (w.personal = e.target.value))} placeholder="e.g. Annual leave request" />
          </label>

          <div className="sbar">
            <span className={status.err ? "err" : "note"}>
              {status.err
                ? status.text
                : `${W.accomplishments.length} update${W.accomplishments.length === 1 ? "" : "s"} and ${W.plan.length} priorit${W.plan.length === 1 ? "y" : "ies"} for ${weekLabel(W.week)}`}
            </span>
            <button
              className="text"
              onClick={() => {
                setList(null);
                setStatus({ text: "" });
                if (editing) router.push("/reports");
              }}
            >
              Discard
            </button>
            <button className="pri" onClick={save} disabled={saving}>
              {saving ? "Saving…" : editing ? "Save changes" : <>Save {list.length > 1 ? `${list.length} weeks` : "update"}</>}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function Section({
  title,
  add,
  onAdd,
  children,
  empty = "None yet.",
}: {
  title: string;
  add: string;
  onAdd: () => void;
  children: React.ReactNode[];
  empty?: string;
}) {
  return (
    <section className="block">
      <h2>{title}</h2>
      <div className="items">{children.length ? children : <p className="mut">{empty}</p>}</div>
      <button style={{ marginTop: 14 }} onClick={onAdd}>
        {add}
      </button>
    </section>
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
