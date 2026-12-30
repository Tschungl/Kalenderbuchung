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
import { getT, pageTitle } from "@/lib/teamLanguage";
import { both, type T } from "@/lib/texts/team";
import { dayInZone, formatTime, hourInZone, instantInZone } from "@/lib/zone";
import { settleJob } from "./actions";

export const generateMetadata = pageTitle("Übersicht", "Overview");

const CALENDAR_HINT = {
  missing: both("Dein Kalender ist nicht verbunden", "Your calendar is not connected"),
  readonly: both("In deinen Kalender lässt sich nichts eintragen", "Nothing can be added to your calendar"),
  broken: both("Dein Kalender ist nicht mehr lesbar", "Your calendar can no longer be read"),
};

const MODE_LABEL = { SINGLE: both("Einzeln", "One person"), COLLECTIVE: both("Alle zusammen", "Everyone together"), ROUND_ROBIN: both("Reihum im Team", "Taking turns") } as const;

function greeting(hour: number, name: string | null, t: T) {
  // „Dr. Anna Weber“ und Ähnliches ganz ausschreiben, sonst reicht der Vorname
  const called = name && /^[^\s.]+\s/.test(name) ? name.split(" ")[0] : name;
  return t(`${hour < 11 ? "Guten Morgen" : hour < 18 ? "Guten Tag" : "Guten Abend"}${called ? `, ${called}` : ""}`, `${hour < 11 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"}${called ? `, ${called}` : ""}`);
}

/** So viele Termine, zu denen eine Antwort fehlt, zeigt die Startseite je Abschnitt */
const MAX_OPEN = 5;

export default async function OverviewPage() {
  const t = await getT();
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
    ? t("Zurzeit sind keine Termine mit dir geplant.", "You have no appointments at the moment.")
    : leftToday > 0
      ? t(`Heute ${leftToday === 1 ? "noch ein Termin" : `noch ${leftToday} Termine`}, ${leftToday === 1 ? "er beginnt" : "der nächste beginnt"} um ${formatTime(following.startTime.getTime(), user.timeZone)} Uhr.`, `${leftToday === 1 ? "One more appointment" : `${leftToday} more appointments`} today, ${leftToday === 1 ? "starting" : "the next one starts"} at ${formatTime(following.startTime.getTime(), user.timeZone)}.`)
      : t(`Heute ist nichts mehr geplant. Der nächste Termin ist am ${formatDateTime(following.startTime, user.timeZone, t.locale)}.`, `Nothing else is planned for today. Your next appointment is on ${formatDateTime(following.startTime, user.timeZone, t.locale)}.`);
  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="page-title">{greeting(hourInZone(now.getTime(), user.timeZone), user.name, t)}</h1>
          <p className="mt-1 text-soft">{summary}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <CopyButton value={bookingPageUrl(org)} label={t("Buchungslink kopieren", "Copy booking link")} className="btn-secondary" />
          <WarmLink href="/dashboard/bookings/neu" className="btn">
            <Icon name="plus" className="h-4 w-4" />
            {t("Termin eintragen", "Add appointment")}
          </WarmLink>
        </div>
      </div>

      {manager && !mailEnabled() && (
        <p className="rounded-xl bg-warn-wash p-4 text-sm text-warn">
          {t("Auf diesem Server ist kein E-Mail-Versand eingerichtet. Kunden bekommen deshalb keine Bestätigungen und Erinnerungen, nur die Einladung aus dem Kalender und bei Gruppenterminen gar nichts. Zum Einrichten SMTP_HOST und die zugehörigen Werte setzen.", "Email is not set up on this server. Customers therefore receive no confirmations or reminders, only the calendar invitation, and nothing at all for group appointments. To set it up, configure SMTP_HOST and the related values.")}
        </p>
      )}

      {calendar !== "ok" && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-2xl bg-warn-wash p-5">
          <div className="min-w-56 flex-1">
            <h2 className="section-title">{t(CALENDAR_HINT[calendar])}</h2>
            <p className="mt-1 text-sm">{t("Bis das behoben ist, zeigt die Buchungsseite keine freien Zeiten mit dir.", "Until this is fixed, the booking page shows no free times with you.")}</p>
          </div>
          <Link href="/dashboard/availability#kalender" className="btn">{t("Kalender prüfen", "Check calendar")}</Link>
        </div>
      )}

      {away && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-2xl bg-warn-wash p-5">
          <div className="min-w-56 flex-1">
            <h2 className="section-title">{t(`Du bist ${periodText(away.days).de} nicht da`, `You are away ${periodText(away.days).en}`)}</h2>
            <p className="mt-1 text-sm">{away.open === 1 ? t("In dieser Zeit steht noch ein Termin mit dir an.", "You still have one appointment during this time.") : t(`In dieser Zeit stehen noch ${away.open} Termine mit dir an.`, `You still have ${away.open} appointments during this time.`)}</p>
          </div>
          <WarmLink href={absencePath(user.id, away.days)} className="btn">{t("Übergeben oder absagen", "Hand over or cancel")}</WarmLink>
        </div>
      )}

      <OpenSection title={t("Wartet auf deine Bestätigung", "Waiting for your confirmation")} bookings={requests} {...rows} more={{ href: "/dashboard/bookings?zeit=anfragen", label: t("Alle Anfragen", "All requests") }} />
      <OpenSection title={t("Steht nicht mehr in deinem Kalender", "No longer in your calendar")} bookings={gone} {...rows} more={{ href: "/dashboard/bookings", label: t("Alle Buchungen", "All bookings") }} />
      <OpenSection title={t("Vom Kunden im Kalender abgesagt", "Cancelled by the customer in their calendar")} bookings={declined} {...rows} more={{ href: "/dashboard/bookings", label: t("Alle Buchungen", "All bookings") }} />

      {manager && next.length === 0 && requests.length === 0 && <FirstSteps org={org} connected={calendar === "ok"} />}

      {failed.length > 0 && (
        <section className="rounded-2xl bg-warn-wash p-5">
          <h2 className="section-title">{t("Das hat trotz mehrerer Versuche nicht geklappt", "This failed after several attempts")}</h2>
          <ul className="mt-3 divide-y divide-line-strong/50">
            {failed.map((job) => (
              <li key={job.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-sm">
                <div className="min-w-56 flex-1">
                  <p className="font-medium break-words">{t(job.text)}</p>
                  {job.error && <p className="text-muted break-words">{job.error}</p>}
                </div>
                <ActionForm action={settleJob} hideMessage className="flex gap-2">
                  <input type="hidden" name="id" value={job.id} />
                  <SubmitButton name="step" value="retry" className="btn-secondary btn-sm">{t("Noch einmal versuchen", "Try again")}</SubmitButton>
                  <SubmitButton name="step" value="done" className="btn-secondary btn-sm">{t("Erledigt", "Done")}</SubmitButton>
                </ActionForm>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="section-title">{t("Deine nächsten Termine", "Your next appointments")}</h2>
          <WarmLink href="/dashboard/bookings" className="link text-sm">{t("Alle Buchungen", "All bookings")}</WarmLink>
        </div>
        <div className="card p-0">
          <DayGroups bookings={next} {...rows} />
          {next.length === 0 && (
            <p className="px-5 py-6 text-soft">{t("Keine kommenden Termine. Teile den Link zu deiner Buchungsseite, dann können Kunden direkt buchen.", "No upcoming appointments. Share the link to your booking page and customers can book straight away.")}</p>
          )}
        </div>
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="section-title">{t("Meeting-Typen", "Meeting types")}</h2>
          {manager && (
            <Link href="/dashboard/event-types/new" className="btn">
              <Icon name="plus" className="h-4 w-4" />
              {t("Neuer Meeting-Typ", "New meeting type")}
            </Link>
          )}
        </div>
        <ul className="card divide-y divide-line p-0">
          {eventTypes.map((et) => (
            <li key={et.id} className="flex flex-wrap items-center gap-x-5 gap-y-3 px-5 py-4">
              <span className={`grid h-12 w-12 shrink-0 place-content-center rounded-xl text-center ${et.active ? "bg-accent-wash text-accent-text" : "bg-raised text-muted"}`}>
                <span className={`font-bold leading-none tabular-nums ${et.moreDurations.length ? "text-xs" : ""}`}>{durationRange(et)}</span>
                <span className="text-[0.6875rem] font-medium">{t("Min.", "min")}</span>
              </span>
              <div className="min-w-48 flex-1">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold">
                  {manager ? <WarmLink href={`/dashboard/event-types/${et.id}`} className="hover:underline">{et.title}</WarmLink> : et.title}
                  {!et.active ? <span className="badge bg-raised text-soft">{t("pausiert", "paused")}</span> : !et.listed && <span className="badge bg-raised text-soft">{t("nur mit Link", "link only")}</span>}
                  {isGroup(et) && <span className="badge bg-raised text-soft">{t("Gruppe, ", "Group, ")}{et.seats}{t(" Plätze", " places")}</span>}
                  {et.requiresConfirmation && <span className="badge bg-raised text-soft">{t("mit Bestätigung", "with confirmation")}</span>}
                  {et.bookableFrom && et.bookableUntil && (
                    et.bookableUntil < today
                      ? <span className="badge bg-warn-wash text-warn">{t("Zeitraum vorbei", "Period is over")}</span>
                      : <span className="badge bg-raised text-soft">{formatPeriod(et.bookableFrom, et.bookableUntil, t.locale)}</span>
                  )}
                </p>
                <p className="text-sm text-muted">
                  {t(MODE_LABEL[et.mode])} · {et.hosts.map((h) => h.user.name ?? h.user.email).join(", ")}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {et.active && <CopyButton value={bookingPageUrl(org, et.slug)} label={t("Link kopieren", "Copy link")} />}
                {manager ? (
                  <>
                    <WarmLink href={`/dashboard/event-types/${et.id}`} className="btn-secondary btn-sm">{t("Bearbeiten", "Edit")}</WarmLink>
                    <EventTypeMenu id={et.id} title={et.title} active={et.active}>
                      {et.active && (
                        <a href={`/${org.slug}/${et.slug}`} target="_blank" className="menu-item">
                          <Icon name="external" className="h-4.5 w-4.5" />
                          {t("Buchungsseite ansehen", "View booking page")}
                        </a>
                      )}
                    </EventTypeMenu>
                  </>
                ) : (
                  et.active && <a href={`/${org.slug}/${et.slug}`} target="_blank" className="btn-secondary btn-sm">{t("Ansehen", "View")}</a>
                )}
              </div>
            </li>
          ))}
          {eventTypes.length === 0 && <li className="px-5 py-6 text-soft">{t("Lege deinen ersten Meeting-Typ an, damit Kunden buchen können.", "Create your first meeting type so that customers can book.")}</li>}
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
async function DayGroups({ bookings, timeZone, ...options }: Bookings & { details?: boolean }) {
  const t = await getT();
  return daysOf(bookings, (b) => b.startTime, timeZone, t).map(({ day, label, items }) => (
    <div key={day} className="border-line [&+&]:border-t">
      <p className="px-5 pt-4 text-sm font-semibold text-muted">{label}</p>
      {items.map((b) => <BookingRow key={b.id} booking={b} timeZone={timeZone} {...options} editable />)}
    </div>
  ));
}
