"use client";
import Link, { useLinkStatus } from "next/link";

// Marks the tab as soon as it is clicked, while its page is still loading
function Label({ children }: { children: string }) {
  const { pending } = useLinkStatus();
  return <span data-pending={pending || undefined}>{children}</span>;
}

export default function Tabs({ tabs, active }: { tabs: { key: string; href: string; label: string }[]; active: string }) {
  return (
    <nav aria-label="Pages">
      {tabs.map((t) => (
        <Link key={t.key} href={t.href} aria-current={t.key === active ? "page" : undefined}>
          <Label>{t.label}</Label>
        </Link>
      ))}
    </nav>
  );
}
