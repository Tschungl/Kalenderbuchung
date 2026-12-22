"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Icon, type IconName } from "@/components/ui/Icon";

const ITEMS: { href: string; label: string; icon: IconName }[] = [
  { href: "/dashboard", label: "Übersicht", icon: "home" },
  { href: "/dashboard/bookings", label: "Buchungen", icon: "calendar" },
  { href: "/dashboard/availability", label: "Verfügbarkeit", icon: "clock" },
  { href: "/dashboard/verhandlungen", label: "Verhandlungen", icon: "chat" },
  { href: "/dashboard/statistik", label: "Statistik", icon: "chart" },
  { href: "/dashboard/team", label: "Team", icon: "people" },
  { href: "/dashboard/settings", label: "Gestaltung", icon: "brush" },
  { href: "/dashboard/integrationen", label: "Integrationen", icon: "plug" },
];

export function NavLinks() {
  const pathname = usePathname();
  /** Seite schon beim Zeigen auf den Link laden, dann ist sie beim Klick meist da */
  const [warm, setWarm] = useState<string | null>(null);
  return (
    <ul className="flex gap-1 lg:flex-col">
      {ITEMS.map(({ href, label, icon }) => {
        const active = href === "/dashboard" ? pathname === href || pathname.startsWith("/dashboard/event-types") : pathname.startsWith(href);
        return (
          <li key={href}>
            <Link
              href={href}
              prefetch={warm === href}
              onPointerEnter={() => setWarm(href)}
              onFocus={() => setWarm(href)}
              aria-current={active ? "page" : undefined}
              className={`flex items-center gap-3 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                active ? "bg-accent text-on-accent" : "text-soft hover:bg-accent-wash hover:text-ink"
              }`}
            >
              <Icon name={icon} className="hidden h-5 w-5 lg:block" />
              <Label text={label} />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Pulsiert, solange die Seite noch lädt */
function Label({ text }: { text: string }) {
  const { pending } = useLinkStatus();
  return <span className={pending ? "animate-pulse" : undefined}>{text}</span>;
}
