"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useId, useState } from "react";
import { isAdminNavigationActive } from "@/lib/admin-navigation";

type Item = { path: string; label: string };

export function AdminNavigation({ items }: { items: Item[] }) {
  const pathname = usePathname();
  const navigationId = useId();
  const [expanded, setExpanded] = useState(false);
  const current = items.find(item => isAdminNavigationActive(pathname, item.path));
  return (
    <>
      {items.length > 0 && (
        <button className="admin-nav-toggle" type="button" aria-expanded={expanded} aria-controls={navigationId} onClick={() => setExpanded(value => !value)}>
          <span>Admin sections{current ? ` · ${current.label}` : ""}</span>
          <span aria-hidden="true">{expanded ? "−" : "+"}</span>
        </button>
      )}
      <nav id={navigationId} aria-label="Admin navigation" data-collapsed={!expanded} onFocusCapture={() => setExpanded(true)}>
        {items.map(item => {
          const active = isAdminNavigationActive(pathname, item.path);
          return <Link href={item.path} key={item.path} aria-current={active ? "page" : undefined}>{item.label}</Link>;
        })}
      </nav>
    </>
  );
}
