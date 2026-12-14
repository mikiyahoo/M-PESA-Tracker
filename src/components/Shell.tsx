import Link from "next/link";
import { signOut } from "@/auth";
import type { CurrentUser } from "@/lib/access";

const TABS = [
  { href: "/", label: "Team overview", key: "overview", managers: true },
  { href: "/reports", label: "Reports", key: "reports" },
  { href: "/submit", label: "Submit report", key: "submit" },
  { href: "/admin", label: "Admin", key: "admin", admins: true },
];

export default function Shell({ user, active, children }: { user: CurrentUser; active: string; children: React.ReactNode }) {
  const tabs = TABS.filter((t) => (!t.managers || user.role !== "employee") && (!t.admins || user.role === "admin"));
  return (
    <>
      <header className="top">
        <div className="wrap">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/mpesa-logo.png" alt="M-PESA" />
          <span className="app">Weekly report tracker</span>
          <nav>
            {tabs.map((t) => (
              <Link key={t.key} href={t.href} className={t.key === active ? "on" : ""}>
                {t.label}
              </Link>
            ))}
          </nav>
          <div className="who">
            <span title={user.email}>{user.name || user.email}</span>
            <span className="role">{user.role}</span>
            <form
              action={async () => {
                "use server";
                await signOut({ redirectTo: "/signin" });
              }}
            >
              <button type="submit">Sign out</button>
            </form>
          </div>
        </div>
      </header>
      <main className="wrap">{children}</main>
    </>
  );
}
