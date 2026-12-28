"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ROLES, type Role } from "@/lib/report";

type Dept = { id: string; name: string; sections: string[]; members: number };
type U = {
  id: string;
  email: string;
  name: string;
  jobTitle: string;
  departmentId: string | null;
  section: string;
  role: Role;
  remind: string;
  lastSeen: string | null;
};

async function call(url: string, method: string, body?: unknown) {
  const r = await fetch(url, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Request failed");
  return j;
}

export default function Admin({ departments, users, me, setup }: { departments: Dept[]; users: U[]; me: string; setup: Record<string, boolean> }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ text: string; err?: boolean }>({ text: "" });
  const [name, setName] = useState("");
  const [sections, setSections] = useState("");
  const [edit, setEdit] = useState<{ id: string; name: string; sections: string } | null>(null);
  const [filter, setFilter] = useState("");
  const [armed, setArmed] = useState("");

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      setMsg({ text: ok });
      router.refresh();
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    }
  };
  const splitSections = (s: string) =>
    s
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
  const shown = users.filter((u) => !filter || (filter === "none" ? !u.departmentId : u.departmentId === filter));

  return (
    <>
      <div className="head">
        <div>
          <h1>Admin</h1>
          <p className="lead">Departments, sections and who can see what. Managers see their own department; admins see everything.</p>
        </div>
      </div>
      <p className={"status " + (msg.err ? "err" : "note")} style={{ marginTop: -16 }} aria-live="polite">
        {msg.text}
      </p>
      <section className="block" style={{ marginBottom: 48 }}>
        <div className="bh" style={{ alignItems: "flex-end" }}>
          <div>
            <h2>People</h2>
            <p className="note">People are added the first time they sign in. Give managers the Manager role and the right department.</p>
          </div>
          <label className="f">
            Show
            <select value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="">Everyone</option>
              <option value="none">No department</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Person</th>
                <th>Department</th>
                <th>Section</th>
                <th>Role</th>
                <th>Reminders</th>
                <th>Last sign-in</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((u) => {
                const d = departments.find((x) => x.id === u.departmentId);
                const patch = (b: Record<string, unknown>) => run(() => call(`/api/admin/users/${u.id}`, "PATCH", b), `Updated ${u.name || u.email}.`);
                return (
                  <tr key={u.id}>
                    <td>
                      <b>{u.name || "—"}</b>
                      <small>{u.jobTitle}</small>
                      <small>{u.email}</small>
                    </td>
                    <td>
                      <select
                        aria-label={`Department for ${u.name || u.email}`}
                        value={u.departmentId || ""}
                        onChange={(e) => patch({ departmentId: e.target.value || null, section: "" })}
                      >
                        <option value="">None</option>
                        {departments.map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      {d && d.sections.length ? (
                        <select aria-label={`Section for ${u.name || u.email}`} value={u.section} onChange={(e) => patch({ section: e.target.value })}>
                          <option value="">None</option>
                          {d.sections.map((s) => (
                            <option key={s}>{s}</option>
                          ))}
                        </select>
                      ) : (
                        <span className="mut">{u.section || "—"}</span>
                      )}
                    </td>
                    <td>
                      <select
                        aria-label={`Role for ${u.name || u.email}`}
                        value={u.role}
                        disabled={u.id === me}
                        onChange={(e) => patch({ role: e.target.value })}
                      >
                        {ROLES.map((r) => (
                          <option key={r} value={r}>
                            {r[0].toUpperCase() + r.slice(1)}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <select aria-label={`Reminders for ${u.name || u.email}`} value={u.remind} onChange={(e) => patch({ remind: e.target.value })}>
                        <option value="yes">On</option>
                        <option value="no">Off</option>
                      </select>
                    </td>
                    <td className="note">{u.lastSeen ? new Date(u.lastSeen).toLocaleDateString() : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <div className="split">
        <div className="main">
          <section className="block">
            <div className="scroll">
              <div className="bh">
                <h2>Departments</h2>
              </div>
              {departments.length ? (
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Sections</th>
                      <th>People</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {departments.map((d) =>
                      edit?.id === d.id ? (
                        <tr key={d.id}>
                          <td>
                            <input type="text" aria-label="Department name" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
                          </td>
                          <td colSpan={2}>
                            <input
                              type="text"
                              aria-label="Sections"
                              value={edit.sections}
                              onChange={(e) => setEdit({ ...edit, sections: e.target.value })}
                              placeholder="Comma-separated"
                            />
                          </td>
                          <td className="end">
                            <button
                              className="pri"
                              onClick={() =>
                                run(
                                  () => call(`/api/admin/departments/${d.id}`, "PATCH", { name: edit.name, sections: splitSections(edit.sections) }),
                                  "Department saved.",
                                ).then(() => setEdit(null))
                              }
                            >
                              Save
                            </button>
                            <button className="text" onClick={() => setEdit(null)}>
                              Cancel
                            </button>
                          </td>
                        </tr>
                      ) : (
                        <tr key={d.id}>
                          <td>{d.name}</td>
                          <td>{d.sections.join(", ") || <span className="mut">None</span>}</td>
                          <td>{d.members}</td>
                          <td className="end">
                            <button className="text" onClick={() => setEdit({ id: d.id, name: d.name, sections: d.sections.join(", ") })}>
                              Edit
                            </button>
                            <button
                              className="text del"
                              disabled={d.members > 0}
                              title={d.members ? "Move its people first" : ""}
                              onClick={() =>
                                armed !== d.id
                                  ? setArmed(d.id)
                                  : run(() => call(`/api/admin/departments/${d.id}`, "DELETE"), `Deleted ${d.name}.`).then(() => setArmed(""))
                              }
                            >
                              {armed === d.id ? "Click again to delete" : "Delete"}
                            </button>
                          </td>
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              ) : (
                <p className="mut">No departments yet. Add the pilot departments first; staff choose theirs when they submit.</p>
              )}
            </div>
          </section>
          <section className="block">
            <div className="bh">
              <h2>Setup</h2>
            </div>
            <ul className="lines">
              {Object.entries(setup).map(([k, v]) => (
                <li key={k} className="person">
                  <span>{k}</span>
                  <span className="st">
                    <i className="dot" style={{ background: v ? "var(--g)" : "var(--field)" }} />
                    {v ? "Ready" : "Not set up"}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
        <aside className="side">
          <section className="block">
            <h2>Add a department</h2>
            <form
              className="stackform"
              onSubmit={(e) => {
                e.preventDefault();
                run(() => call("/api/admin/departments", "POST", { name, sections: splitSections(sections) }), `Added ${name}.`).then(() => {
                  setName("");
                  setSections("");
                });
              }}
            >
              <label className="f">
                Name
                <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. M-PESA Merchant Payment" required />
              </label>
              <label className="f">
                Sections (optional, comma-separated)
                <input type="text" value={sections} onChange={(e) => setSections(e.target.value)} placeholder="e.g. Product, Design" />
              </label>
              <div>
                <button className="pri" type="submit">
                  Add department
                </button>
              </div>
            </form>
          </section>
        </aside>
      </div>
    </>
  );
}
