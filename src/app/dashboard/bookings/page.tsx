import { BookingFilter } from "@/components/dashboard/BookingFilter";
import { BookingDays } from "@/components/dashboard/BookingRow";
import { Changed, Done, Missed } from "@/components/dashboard/Changed";
import { Week } from "@/components/dashboard/Week";
import { Icon } from "@/components/ui/Icon";
import { WarmLink } from "@/components/ui/WarmLink";
import { appointments } from "@/lib/appointments";
import { MAX_ROWS, PAGE, ROW_DETAILS, bookingsWhere, openRequests, readBookingFilter, readLimit, visibleBookings, type View } from "@/lib/bookingFilter";
import { isDay } from "@/lib/calendarGrid";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/mail";
import { storable } from "@/lib/security/input";
import { seriesOf } from "@/lib/series";
import { MAX_SERIES } from "@/lib/seriesDates";
import { accessOf, canManage, requireMember } from "@/lib/session";
import { getT, pageTitle } from "@/lib/teamLanguage";
import { both, type Both } from "@/lib/texts/team";
import { instantSchema } from "@/lib/validation";

export const generateMetadata = pageTitle("Buchungen", "Bookings");

const NOTHING: Record<View, Both> = {
  kommend: both("Zurzeit sind keine Termine gebucht.", "No appointments are booked at the moment."),
  vergangen: both("Noch keine vergangenen Termine.", "No past appointments yet."),
  anfragen: both("Keine offenen Anfragen.", "No open requests."),
};

type Search = {
  host?: string;
  zeit?: string;
  suche?: string;
  anzahl?: string;
  /** Ein Tag der Woche, die zu sehen sein soll */
  ab?: string;
  /** Gerade wurde ein Termin übergeben */
  uebergeben?: string;
  /** Kennung des Termins, der gerade eingetragen oder verschoben wurde */
  eingetragen?: string;
  verschoben?: string;
  /** Zeiten einer Serie, für die das Eintragen nicht geklappt hat */
  fehlen?: string;
};

export default async function BookingsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const t = await getT();
  const ctx = await requireMember();
  const { org, user, membership, loneHost } = ctx;
  const access = accessOf(ctx);
  const params = await searchParams;
  const filter = readBookingFilter(params);
  const { view, host, query } = filter;
  const week = params.zeit === "woche";
  const limit = readLimit(params.anzahl);
  const manager = canManage(membership.role);
  const changed = params.eingetragen ?? params.verschoben;

  const where = bookingsWhere(access, filter);
  const direction = view === "vergangen" ? ("desc" as const) : ("asc" as const);
  const [found, hosts, requests, withRequests, done] = await Promise.all([
    // Wer nach einem Kunden sucht, will dessen Buchungen sehen und keine Gruppen
    week ? [] : query ? db.booking.findMany({ where, include: ROW_DETAILS, orderBy: { startTime: direction }, take: limit + 1 }) : appointments(where, { direction, limit: limit + 1 }),
    access.onlyHost
      ? []
      : db.user.findMany({
          where: { memberships: { some: { organizationId: org.id } } },
          select: { id: true, name: true, email: true },
          orderBy: { name: "asc" },
        }),
    db.booking.count({ where: openRequests(access) }),
    db.eventType.count({ where: { organizationId: org.id, archivedAt: null, requiresConfirmation: true } }),
    changed ? db.booking.findFirst({ where: { id: storable(String(changed)), ...visibleBookings(access) }, include: ROW_DETAILS }) : null,
  ]);
  const bookings = found.slice(0, limit);
  const series = done?.seriesId && params.eingetragen ? (await seriesOf(access, done.seriesId)).length : undefined;
  const missing = String(params.fehlen ?? "").split(",").slice(0, MAX_SERIES).flatMap((start) => instantSchema.safeParse(start).data ?? []);

  const shown = week ? "woche" : view;
  const link = (change: Search, path = "/dashboard/bookings") => {
    const next = new URLSearchParams();
    for (const [key, value] of Object.entries({ zeit: shown, host, suche: query, ...change })) if (value) next.set(key, value);
    return `${path}?${next}`;
  };
  const tab = (to: typeof shown, label: string, count = 0) => (
    <WarmLink
      href={link({ zeit: to, ...(to === "woche" && { suche: "" }) })}
      aria-current={shown === to ? "page" : undefined}
      className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold sm:px-4 ${shown === to ? "bg-surface text-ink shadow-sm" : "text-soft hover:text-ink"}`}
    >
      {label}
      {count > 0 && <span className="badge bg-warn-wash px-2 text-warn">{count}</span>}
    </WarmLink>
  );
  const people = hosts.length > 1 ? hosts.map((h) => ({ id: h.id, name: h.name ?? h.email ?? t("Ohne Namen", "No name") })) : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">{t("Buchungen", "Bookings")}</h1>
        <div className="flex flex-wrap gap-2">
          {manager && bookings.length > 0 && (
            <a className="btn-secondary" href={link({}, "/dashboard/bookings/export")} download title={t("Alle Buchungen dieser Auswahl als CSV für Excel", "All bookings in this selection as CSV for Excel")}>
              <Icon name="download" className="h-4 w-4" />
              {t("Als Tabelle laden", "Download as table")}
            </a>
          )}
          <WarmLink href="/dashboard/bookings/neu" className="btn">
            <Icon name="plus" className="h-4 w-4" />
            {t("Termin eintragen", "Add appointment")}
          </WarmLink>
        </div>
      </div>
      {params.uebergeben && <Done>{t("Der Termin ist übergeben. Alle Beteiligten bekommen eine E-Mail.", "The appointment has been handed over. Everyone involved will receive an email.")}</Done>}
      {done && <Done><Changed booking={done} moved={!!params.verschoben} series={series} timeZone={user.timeZone} /></Done>}
      {done && missing.length > 0 && (
        <Missed>
          {missing.length === 1 ? t("Ein Termin fehlt", "One appointment is missing") : t(`${missing.length} Termine fehlen`, `${missing.length} appointments are missing`)}{t(", weil die Zeit inzwischen belegt war oder der Kalender nicht geantwortet hat: ", " because the time was taken in the meantime or the calendar did not respond: ")}{missing.map((start) => formatDateTime(start, user.timeZone, t.locale)).join("; ")}.
        </Missed>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex rounded-xl bg-line/70 p-1">
          {tab("kommend", t("Kommend", "Upcoming"))}
          {tab("woche", t("Woche", "Week"))}
          {(requests > 0 || withRequests > 0 || view === "anfragen") && tab("anfragen", t("Anfragen", "Requests"), requests)}
          {tab("vergangen", t("Vergangen", "Past"))}
        </div>
        {week ? (
          people.length > 0 && <BookingFilter keep={{ zeit: "woche", ...(isDay(params.ab) && { ab: params.ab }) }} host={host} hosts={people} everyone={both("Ganzes Team", "Whole team")} />
        ) : (
          <BookingFilter keep={{ zeit: view }} host={host} hosts={people} query={query} />
        )}
      </div>
      {week ? (
        <Week
          access={access}
          host={access.onlyHost ?? loneHost ?? people.find((p) => p.id === host)?.id}
          day={params.ab}
          viewer={user}
          manager={manager}
          link={({ ab, host: to = host }) => link({ ab, host: to })}
        />
      ) : (
        <>
          <BookingDays bookings={bookings} timeZone={user.timeZone} onlyHost={manager ? undefined : user.id} loneHost={loneHost} />
          {bookings.length === 0 && (
            <p className="card text-soft">
              {query || host ? t("Dazu wurde nichts gefunden.", "Nothing was found.") : t(NOTHING[view])}
            </p>
          )}
          {found.length > limit && limit < MAX_ROWS && (
            <div className="text-center">
              <WarmLink href={link({ anzahl: String(limit + PAGE) })} scroll={false} className="btn-secondary">{t("Weitere anzeigen", "Show more")}</WarmLink>
            </div>
          )}
        </>
      )}
    </div>
  );
}
