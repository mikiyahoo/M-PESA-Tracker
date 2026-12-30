import Link from "next/link";
import { demoMode, signOut } from "@/auth";
import { temporaryDb } from "@/db";
import type { CurrentUser } from "@/lib/access";

const TABS = [
  { href: "/today", label: "Today", key: "today", admins: true },
  { href: "/", label: "Team", key: "overview", managers: true },
  { href: "/reports", label: "Reports", key: "reports" },
  { href: "/submit", label: "Submit", key: "submit" },
  { href: "/admin", label: "Admin", key: "admin", admins: true },
];

export default function Shell({ user, active, children }: { user: CurrentUser; active: string; children: React.ReactNode }) {
  const tabs = TABS.filter((t) => (!t.managers || user.role !== "employee") && (!t.admins || user.role === "admin"));
  return (
    <>
      <header className="top">
        <div className="wrap">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/mpesa-logo.png" alt="M-PESA weekly report tracker" />
          <nav>
            {tabs.map((t) => (
              <Link key={t.key} href={t.href} aria-current={t.key === active ? "page" : undefined}>
                {t.label}
              </Link>
            ))}
          </nav>
          <div className="who">
            <span title={user.email}>
              {user.name || user.email}
              <small>{user.role[0].toUpperCase() + user.role.slice(1)}</small>
            </span>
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
      {demoMode && (
        <p className="demobar">
          <span className="wrap">
            {temporaryDb
              ? "Public demo with a made-up team. Your changes stay in this browser for a day, so use made-up reports only."
              : "Public demo. Anyone with the link can see and change what is saved here, so use made-up reports only."}
          </span>
        </p>
      )}
      <main className="wrap">{children}</main>
    </>
  );
}
