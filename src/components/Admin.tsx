"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ROLES, type Role } from "@/lib/report";

type Dept = { id: string; name: string; sections: string[]; members: number };
type U = { id: string; email: string; name: string; jobTitle: string; departmentId: string | null; section: string; role: Role; remind: string; lastSeen: string | null };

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

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      setMsg({ text: ok });
      router.refresh();
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    }
  };
  const splitSections = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);
  const shown = users.filter((u) => !filter || (filter === "none" ? !u.departmentId : u.departmentId === filter));

  return (
    <>
      <div className="head">
        <div>
          <h1>Admin</h1>
          <p className="sub">Departments, sections and who can see what. Managers see their own department; admins see everything.</p>
        </div>
      </div>
      <p className={msg.err ? "err" : "note"} aria-live="polite">
        {msg.text}
      </p>
      <div className="grid2">
        <div className="panel">
          <h2>Departments</h2>
          {departments.length ? (
            <table className="admin">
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
                        <input type="text" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
                      </td>
                      <td colSpan={2}>
                        <input type="text" value={edit.sections} onChange={(e) => setEdit({ ...edit, sections: e.target.value })} placeholder="Comma-separated" />
                      </td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        <button
                          className="pri"
                          onClick={() =>
                            run(() => call(`/api/admin/departments/${d.id}`, "PATCH", { name: edit.name, sections: splitSections(edit.sections) }), "Department saved.").then(() =>
                              setEdit(null),
                            )
                          }
                        >
                          Save
                        </button>
                        <button className="ghost" onClick={() => setEdit(null)}>
                          Cancel
                        </button>
                      </td>
                    </tr>
                  ) : (
                    <tr key={d.id}>
                      <td>{d.name}</td>
                      <td>
                        <div className="chips">
                          {d.sections.map((s) => (
                            <span key={s}>{s}</span>
                          ))}
                        </div>
                      </td>
                      <td>{d.members}</td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        <button className="ghost" onClick={() => setEdit({ id: d.id, name: d.name, sections: d.sections.join(", ") })}>
                          Edit
                        </button>
                        <button
                          className="del"
                          disabled={d.members > 0}
                          title={d.members ? "Move its people first" : ""}
                          onClick={() => confirm(`Delete ${d.name}?`) && run(() => call(`/api/admin/departments/${d.id}`, "DELETE"), "Department deleted.")}
                        >
                          Delete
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
        <div className="panel tint">
          <h2>Add a department</h2>
          <form
            style={{ display: "grid", gap: 10 }}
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
          <h2 style={{ marginTop: 24 }}>Setup status</h2>
          <ul className="carry">
            {Object.entries(setup).map(([k, v]) => (
              <li key={k}>
                <span className={v ? "ok" : "no"}>{v ? "Ready" : "Not set"}</span> · {k}
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="panel">
        <div className="row" style={{ justifyContent: "space-between", marginBottom: 10 }}>
          <h2 style={{ margin: 0 }}>People ({users.length})</h2>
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
        <p className="note" style={{ marginTop: 0 }}>
          People are added the first time they sign in. Give managers the Manager role and the right department.
        </p>
        <div className="scroll">
          <table className="admin">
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
                      <div className="note">
                        {u.email}
                        {u.jobTitle ? " · " + u.jobTitle : ""}
                      </div>
                    </td>
                    <td>
                      <select value={u.departmentId || ""} onChange={(e) => patch({ departmentId: e.target.value || null, section: "" })}>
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
                        <select value={u.section} onChange={(e) => patch({ section: e.target.value })}>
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
                      <select value={u.role} disabled={u.id === me} onChange={(e) => patch({ role: e.target.value })}>
                        {ROLES.map((r) => (
                          <option key={r} value={r}>
                            {r[0].toUpperCase() + r.slice(1)}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <select value={u.remind} onChange={(e) => patch({ remind: e.target.value })}>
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
      </div>
    </>
  );
}
