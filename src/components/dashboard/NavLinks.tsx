"use client";

import { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { useT } from "@/components/TeamLanguage";
import { Icon, type IconName } from "@/components/ui/Icon";
import { WarmLink } from "@/components/ui/WarmLink";
import "./install";
import { both, type Both } from "@/lib/texts/team";

type Item = { href: string; label: Both; icon: IconName };

const DAILY: Item[] = [
  { href: "/dashboard", label: both("Übersicht", "Overview"), icon: "home" },
  { href: "/dashboard/bookings", label: both("Buchungen", "Bookings"), icon: "calendar" },
  { href: "/dashboard/availability", label: both("Verfügbarkeit", "Availability"), icon: "clock" },
];
const MORE: Item[] = [
  { href: "/dashboard/kunden", label: both("Kunden", "Customers"), icon: "contact" },
  { href: "/dashboard/verhandlungen", label: both("Verhandlungen", "Negotiations"), icon: "chat" },
  { href: "/dashboard/statistik", label: both("Statistik", "Statistics"), icon: "chart" },
  { href: "/dashboard/team", label: both("Team", "Team"), icon: "people" },
  { href: "/dashboard/gestaltung", label: both("Gestaltung", "Design"), icon: "brush" },
  { href: "/dashboard/integrationen", label: both("Integrationen", "Integrations"), icon: "plug" },
  { href: "/dashboard/settings", label: both("Einstellungen", "Settings"), icon: "settings" },
];

/** Nur für die Person, die den Server betreibt */
const OPERATOR: Item = { href: "/dashboard/betrieb", label: both("Betrieb", "Operations"), icon: "server" };

/** Seiten, die zu einem Menüpunkt gehören, obwohl ihre Adresse anders beginnt */
const ALSO: Record<string, string> = { "/dashboard": "/dashboard/event-types", "/dashboard/availability": "/dashboard/abwesenheit", "/dashboard/settings": "/dashboard/protokoll" };
const isActive = (pathname: string, href: string) =>
  (href === "/dashboard" ? pathname === href : pathname.startsWith(href)) || (href in ALSO && pathname.startsWith(ALSO[href]));

/** Offene Anfragen, die auf die angemeldete Person warten */
type Requests = { requests: number };
type Props = Requests & { operator: boolean };
const hasRequests = (href: string, requests: number) => href === "/dashboard/bookings" && requests > 0;

function Count({ requests, className }: Requests & { className: string }) {
  const t = useT();
  return (
    <span className={`badge bg-warn-wash px-2 text-warn ${className}`}>
      {requests > 99 ? "99+" : requests}
      <span className="sr-only">{requests === 1 ? t("offene Anfrage", "open request") : t("offene Anfragen", "open requests")}</span>
    </span>
  );
}

/** Seitenleiste auf großen Bildschirmen */
export function NavLinks({ requests, operator }: Props) {
  const pathname = usePathname();
  return (
    <ul className="flex flex-col gap-1">
      {[...DAILY, ...MORE, ...(operator ? [OPERATOR] : [])].map(({ href, label, icon }) => {
        const active = isActive(pathname, href);
        return (
          <li key={href}>
            <WarmLink
              href={href}
              aria-current={active ? "page" : undefined}
              className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                active ? "bg-accent text-on-accent" : "text-soft hover:bg-accent-wash hover:text-ink"
              }`}
            >
              <Icon name={icon} />
              <Label text={label} />
              {hasRequests(href, requests) && <Count requests={requests} className="ml-auto" />}
            </WarmLink>
          </li>
        );
      })}
    </ul>
  );
}

/** Leiste am unteren Rand auf dem Handy. Alles Seltenere steht unter „Mehr“, zusammen mit `children`. */
export function MobileNav({ requests, operator, children }: Props & { children: React.ReactNode }) {
  const t = useT();
  const pathname = usePathname();
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (sheet.current?.matches(":popover-open")) sheet.current.hidePopover();
  }, [pathname]);
  const more = operator ? [...MORE, OPERATOR] : MORE;
  const inMore = more.some((item) => isActive(pathname, item.href));
  const tab = (active: boolean) =>
    `relative flex w-full flex-col items-center gap-0.5 px-1 pb-2 pt-2 text-[0.6875rem] font-semibold ${active ? "text-accent-text" : "text-muted"}`;
  const mark = (active: boolean) => `grid h-7 w-14 place-items-center rounded-full transition-colors ${active ? "bg-accent-wash" : ""}`;
  return (
    <>
      <ul className="mx-auto grid max-w-md grid-cols-4">
        {DAILY.map(({ href, label, icon }) => {
          const active = isActive(pathname, href);
          return (
            <li key={href}>
              <WarmLink href={href} aria-current={active ? "page" : undefined} className={tab(active)}>
                <span className={mark(active)}><Icon name={icon} /></span>
                <Label text={label} />
                {hasRequests(href, requests) && <Count requests={requests} className="absolute left-1/2 top-1 ml-1.5" />}
              </WarmLink>
            </li>
          );
        })}
        <li>
          <button type="button" popoverTarget="mehr" className={tab(inMore)}>
            <span className={mark(inMore)}><Icon name="menu" /></span>
            {t("Mehr", "More")}
          </button>
        </li>
      </ul>
      <div ref={sheet} id="mehr" popover="auto" className="sheet">
        <ul className="grid grid-cols-2 gap-1">
          {more.map(({ href, label, icon }) => {
            const active = isActive(pathname, href);
            return (
              <li key={href}>
                <WarmLink href={href} aria-current={active ? "page" : undefined} className={`menu-item min-h-12 ${active ? "bg-accent-wash text-accent-text" : ""}`}>
                  <Icon name={icon} />
                  <Label text={label} />
                </WarmLink>
              </li>
            );
          })}
        </ul>
        <div className="mt-3 border-t border-line pt-3">{children}</div>
        <WarmLink href="/dashboard/konto#app" className="menu-item browser-only mt-1 min-h-11 text-soft">
          <Icon name="download" />
          {t("Als App auf den Startbildschirm", "Add to home screen as an app")}
        </WarmLink>
      </div>
    </>
  );
}

/** Pulsiert, solange die Seite noch lädt */
function Label({ text }: { text: Both }) {
  const t = useT();
  const { pending } = useLinkStatus();
  return <span className={pending ? "animate-pulse" : undefined}>{t(text)}</span>;
}
