"use client";

import { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "@/components/ui/Icon";
import { WarmLink } from "@/components/ui/WarmLink";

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
  return (
    <ul className="flex gap-1 lg:flex-col">
      {ITEMS.map(({ href, label, icon }) => {
        const active = href === "/dashboard" ? pathname === href || pathname.startsWith("/dashboard/event-types") : pathname.startsWith(href);
        return (
          <li key={href}>
            <WarmLink
              href={href}
              aria-current={active ? "page" : undefined}
              className={`flex items-center gap-3 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                active ? "bg-accent text-on-accent" : "text-soft hover:bg-accent-wash hover:text-ink"
              }`}
            >
              <Icon name={icon} className="hidden h-5 w-5 lg:block" />
              <Label text={label} />
            </WarmLink>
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
