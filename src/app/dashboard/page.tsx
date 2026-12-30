import type { Prisma } from "@prisma/client";
import Link from "next/link";
import { BookingRow } from "@/components/dashboard/BookingRow";
import { EventTypeMenu } from "@/components/dashboard/EventTypeMenu";
import { FirstSteps } from "@/components/dashboard/FirstSteps";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { CopyButton } from "@/components/ui/CopyButton";
import { Icon } from "@/components/ui/Icon";
import { WarmLink } from "@/components/ui/WarmLink";
import { plannedAbsences } from "@/lib/absence";
import { absencePath, periodText } from "@/lib/absencePlan";
import { appointments } from "@/lib/appointments";
import { bookingPageUrl } from "@/lib/appUrl";
import { earliestStart } from "@/lib/availability";
import { durationRange } from "@/lib/bookable";
import { ROW_DETAILS, openRequests, visibleBookings } from "@/lib/bookingFilter";
import { CONNECTION, connectionOf } from "@/lib/calendarAccounts";
import { addDays, daysOf, formatPeriod } from "@/lib/calendarGrid";
import { db } from "@/lib/db";
import { countAppointments } from "@/lib/group";
import { failedJobs } from "@/lib/jobs";
import { formatDateTime, mailEnabled } from "@/lib/mail";
import { isGroup } from "@/lib/seats";
import { canManage, requireMember } from "@/lib/session";
import { dayInZone, formatTime, hourInZone, instantInZone } from "@/lib/zone";
import { settleJob } from "./actions";

export const metadata = { title: "Übersicht" };

const CALENDAR_HINT = {
  missing: "Dein Kalender ist nicht verbunden",
  readonly: "In deinen Kalender lässt sich nichts eintragen",
  broken: "Dein Kalender ist nicht mehr lesbar",
};

const MODE_LABEL = { SINGLE: "Einzeln", COLLECTIVE: "Alle zusammen", ROUND_ROBIN: "Reihum im Team" } as const;

function greeting(hour: number, name: string | null) {
  // „Dr. Anna Weber“ und Ähnliches ganz ausschreiben, sonst reicht der Vorname
  const called = name && /^[^\s.]+\s/.test(name) ? name.split(" ")[0] : name;
  return `${hour < 11 ? "Guten Morgen" : hour < 18 ? "Guten Tag" : "Guten Abend"}${called ? `, ${called}` : ""}`;
}

/** So viele Termine, zu denen eine Antwort fehlt, zeigt die Startseite je Abschnitt */
const MAX_OPEN = 5;

export default async function OverviewPage() {
  const { org, user, membership, loneHost } = await requireMember();
  const manager = canManage(membership.role);
  const now = new Date();
  const today = dayInZone(now.getTime(), user.timeZone);
  const access = { organizationId: org.id, onlyHost: user.id };
  const mine: Prisma.BookingWhereInput = { ...visibleBookings(access), status: "CONFIRMED" };
  const [eventTypes, requests, gone, declined, next, leftToday, failed, me, absences] = await Promise.all([
    db.eventType.findMany({
      where: { organizationId: org.id, archivedAt: null },
      include: { hosts: { orderBy: { id: "asc" }, select: { user: { select: { name: true, email: true } } } } },
      orderBy: { createdAt: "asc" },
    }),
    db.booking.findMany({ where: openRequests(access, now), include: ROW_DETAILS, orderBy: { startTime: "asc" }, take: MAX_OPEN + 1 }),
    appointments({ ...mine, startTime: { gt: now }, calendarGoneAt: { not: null } }, { limit: MAX_OPEN + 1 }),
    appointments({ ...mine, startTime: { gt: now }, calendarGoneAt: null, calendarDeclinedAt: { not: null } }, { limit: MAX_OPEN + 1 }),
    appointments({ ...mine, startTime: { gte: earliestStart(now) }, endTime: { gte: now } }, { limit: 4 }),
    countAppointments({ ...mine, startTime: { gt: now, lt: new Date(instantInZone(addDays(today, 1), "00:00", user.timeZone)) } }),
    manager ? failedJobs(org.id) : [],
    db.user.findUniqueOrThrow({ where: { id: user.id }, select: CONNECTION }),
    plannedAbsences(org.id, user.id),
  ]);
  const away = absences.find((a) => a.open > 0);
  const calendar = connectionOf(me).state;
  const rows = { timeZone: user.timeZone, loneHost };
  const following = next.find((b) => b.startTime > now);
  const summary = !following
    ? "Zurzeit sind keine Termine mit dir geplant."
    : leftToday > 0
      ? `Heute ${leftToday === 1 ? "noch ein Termin" : `noch ${leftToday} Termine`}, ${leftToday === 1 ? "er beginnt" : "der nächste beginnt"} um ${formatTime(following.startTime.getTime(), user.timeZone)} Uhr.`
      : `Heute ist nichts mehr geplant. Der nächste Termin ist am ${formatDateTime(following.startTime, user.timeZone)}.`;
  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="page-title">{greeting(hourInZone(now.getTime(), user.timeZone), user.name)}</h1>
          <p className="mt-1 text-soft">{summary}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <CopyButton value={bookingPageUrl(org)} label="Buchungslink kopieren" className="btn-secondary" />
          <WarmLink href="/dashboard/bookings/neu" className="btn">
            <Icon name="plus" className="h-4 w-4" />
            Termin eintragen
          </WarmLink>
        </div>
      </div>

      {manager && !mailEnabled() && (
        <p className="rounded-xl bg-warn-wash p-4 text-sm text-warn">
          Auf diesem Server ist kein E-Mail-Versand eingerichtet. Kunden bekommen deshalb keine Bestätigungen und Erinnerungen,
          nur die Einladung aus dem Kalender und bei Gruppenterminen gar nichts. Zum Einrichten SMTP_HOST und die zugehörigen Werte setzen.
        </p>
      )}

      {calendar !== "ok" && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-2xl bg-warn-wash p-5">
          <div className="min-w-56 flex-1">
            <h2 className="section-title">{CALENDAR_HINT[calendar]}</h2>
            <p className="mt-1 text-sm">Bis das behoben ist, zeigt die Buchungsseite keine freien Zeiten mit dir.</p>
          </div>
          <Link href="/dashboard/availability#kalender" className="btn">Kalender prüfen</Link>
        </div>
      )}

      {away && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-2xl bg-warn-wash p-5">
          <div className="min-w-56 flex-1">
            <h2 className="section-title">Du bist {periodText(away.days)} nicht da</h2>
            <p className="mt-1 text-sm">In dieser Zeit {away.open === 1 ? "steht noch ein Termin" : `stehen noch ${away.open} Termine`} mit dir an.</p>
          </div>
          <WarmLink href={absencePath(user.id, away.days)} className="btn">Übergeben oder absagen</WarmLink>
        </div>
      )}

      <OpenSection title="Wartet auf deine Bestätigung" bookings={requests} {...rows} more={{ href: "/dashboard/bookings?zeit=anfragen", label: "Alle Anfragen" }} />
      <OpenSection title="Steht nicht mehr in deinem Kalender" bookings={gone} {...rows} more={{ href: "/dashboard/bookings", label: "Alle Buchungen" }} />
      <OpenSection title="Vom Kunden im Kalender abgesagt" bookings={declined} {...rows} more={{ href: "/dashboard/bookings", label: "Alle Buchungen" }} />

      {manager && next.length === 0 && requests.length === 0 && <FirstSteps org={org} connected={calendar === "ok"} />}

      {failed.length > 0 && (
        <section className="rounded-2xl bg-warn-wash p-5">
          <h2 className="section-title">Das hat trotz mehrerer Versuche nicht geklappt</h2>
          <ul className="mt-3 divide-y divide-line-strong/50">
            {failed.map((job) => (
              <li key={job.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-sm">
                <div className="min-w-56 flex-1">
                  <p className="font-medium break-words">{job.text}</p>
                  {job.error && <p className="text-muted break-words">{job.error}</p>}
                </div>
                <ActionForm action={settleJob} hideMessage className="flex gap-2">
                  <input type="hidden" name="id" value={job.id} />
                  <SubmitButton name="step" value="retry" className="btn-secondary btn-sm">Noch einmal versuchen</SubmitButton>
                  <SubmitButton name="step" value="done" className="btn-secondary btn-sm">Erledigt</SubmitButton>
                </ActionForm>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="section-title">Deine nächsten Termine</h2>
          <WarmLink href="/dashboard/bookings" className="link text-sm">Alle Buchungen</WarmLink>
        </div>
        <div className="card p-0">
          <DayGroups bookings={next} {...rows} />
          {next.length === 0 && (
            <p className="px-5 py-6 text-soft">Keine kommenden Termine. Teile den Link zu deiner Buchungsseite, dann können Kunden direkt buchen.</p>
          )}
        </div>
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="section-title">Meeting-Typen</h2>
          {manager && (
            <Link href="/dashboard/event-types/new" className="btn">
              <Icon name="plus" className="h-4 w-4" />
              Neuer Meeting-Typ
            </Link>
          )}
        </div>
        <ul className="card divide-y divide-line p-0">
          {eventTypes.map((et) => (
            <li key={et.id} className="flex flex-wrap items-center gap-x-5 gap-y-3 px-5 py-4">
              <span className={`grid h-12 w-12 shrink-0 place-content-center rounded-xl text-center ${et.active ? "bg-accent-wash text-accent-text" : "bg-raised text-muted"}`}>
                <span className={`font-bold leading-none tabular-nums ${et.moreDurations.length ? "text-xs" : ""}`}>{durationRange(et)}</span>
                <span className="text-[0.6875rem] font-medium">Min.</span>
              </span>
              <div className="min-w-48 flex-1">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold">
                  {manager ? <WarmLink href={`/dashboard/event-types/${et.id}`} className="hover:underline">{et.title}</WarmLink> : et.title}
                  {!et.active ? <span className="badge bg-raised text-soft">pausiert</span> : !et.listed && <span className="badge bg-raised text-soft">nur mit Link</span>}
                  {isGroup(et) && <span className="badge bg-raised text-soft">Gruppe, {et.seats} Plätze</span>}
                  {et.requiresConfirmation && <span className="badge bg-raised text-soft">mit Bestätigung</span>}
                  {et.bookableFrom && et.bookableUntil && (
                    et.bookableUntil < today
                      ? <span className="badge bg-warn-wash text-warn">Zeitraum vorbei</span>
                      : <span className="badge bg-raised text-soft">{formatPeriod(et.bookableFrom, et.bookableUntil)}</span>
                  )}
                </p>
                <p className="text-sm text-muted">
                  {MODE_LABEL[et.mode]} · {et.hosts.map((h) => h.user.name ?? h.user.email).join(", ")}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {et.active && <CopyButton value={bookingPageUrl(org, et.slug)} label="Link kopieren" />}
                {manager ? (
                  <>
                    <WarmLink href={`/dashboard/event-types/${et.id}`} className="btn-secondary btn-sm">Bearbeiten</WarmLink>
                    <EventTypeMenu id={et.id} title={et.title} active={et.active}>
                      {et.active && (
                        <a href={`/${org.slug}/${et.slug}`} target="_blank" className="menu-item">
                          <Icon name="external" className="h-4.5 w-4.5" />
                          Buchungsseite ansehen
                        </a>
                      )}
                    </EventTypeMenu>
                  </>
                ) : (
                  et.active && <a href={`/${org.slug}/${et.slug}`} target="_blank" className="btn-secondary btn-sm">Ansehen</a>
                )}
              </div>
            </li>
          ))}
          {eventTypes.length === 0 && <li className="px-5 py-6 text-soft">Lege deinen ersten Meeting-Typ an, damit Kunden buchen können.</li>}
        </ul>
      </section>
    </div>
  );
}

type Bookings = { bookings: React.ComponentProps<typeof BookingRow>["booking"][]; timeZone: string; loneHost?: string };

/** Termine, zu denen eine Antwort fehlt */
function OpenSection({ title, bookings, more, ...rows }: Bookings & { title: string; more: { href: string; label: string } }) {
  if (!bookings.length) return null;
  return (
    <section>
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="section-title">{title}</h2>
        {bookings.length > MAX_OPEN && <WarmLink href={more.href} className="link shrink-0 text-sm">{more.label}</WarmLink>}
      </div>
      <div className="card border-warn/40 p-0">
        <DayGroups bookings={bookings.slice(0, MAX_OPEN)} {...rows} details />
      </div>
    </section>
  );
}

/** Eigene Termine nach Tagen, in einer gemeinsamen Karte */
function DayGroups({ bookings, timeZone, ...options }: Bookings & { details?: boolean }) {
  return daysOf(bookings, (b) => b.startTime, timeZone).map(({ day, label, items }) => (
    <div key={day} className="border-line [&+&]:border-t">
      <p className="px-5 pt-4 text-sm font-semibold text-muted">{label}</p>
      {items.map((b) => <BookingRow key={b.id} booking={b} timeZone={timeZone} {...options} editable />)}
    </div>
  ));
}
