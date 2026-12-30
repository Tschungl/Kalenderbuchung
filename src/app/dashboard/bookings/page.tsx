import { BookingFilter } from "@/components/dashboard/BookingFilter";
import { BookingDays } from "@/components/dashboard/BookingRow";
import { Icon } from "@/components/ui/Icon";
import { WarmLink } from "@/components/ui/WarmLink";
import { appointments } from "@/lib/appointments";
import { MAX_ROWS, PAGE, ROW_DETAILS, bookingsWhere, openRequests, readBookingFilter, readLimit, visibleBookings, type View } from "@/lib/bookingFilter";
import { db } from "@/lib/db";
import { formatDateTime, mailEnabled } from "@/lib/mail";
import { storable } from "@/lib/security/input";
import { accessOf, canManage, requireMember } from "@/lib/session";

export const metadata = { title: "Buchungen" };

const NOTHING: Record<View, string> = {
  kommend: "Zurzeit sind keine Termine gebucht.",
  vergangen: "Noch keine vergangenen Termine.",
  anfragen: "Keine offenen Anfragen.",
};

type Search = {
  host?: string;
  zeit?: string;
  suche?: string;
  anzahl?: string;
  /** Gerade wurde ein Termin übergeben */
  uebergeben?: string;
  /** Kennung des Termins, der gerade eingetragen oder verschoben wurde */
  eingetragen?: string;
  verschoben?: string;
};

export default async function BookingsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const ctx = await requireMember();
  const { org, user, membership, loneHost } = ctx;
  const access = accessOf(ctx);
  const params = await searchParams;
  const filter = readBookingFilter(params);
  const { view, host, query } = filter;
  const limit = readLimit(params.anzahl);
  const manager = canManage(membership.role);
  const changed = params.eingetragen ?? params.verschoben;

  const where = bookingsWhere(access, filter);
  const direction = view === "vergangen" ? ("desc" as const) : ("asc" as const);
  const [found, hosts, requests, withRequests, done] = await Promise.all([
    // Wer nach einem Kunden sucht, will dessen Buchungen sehen und keine Gruppen
    query ? db.booking.findMany({ where, include: ROW_DETAILS, orderBy: { startTime: direction }, take: limit + 1 }) : appointments(where, { direction, limit: limit + 1 }),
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

  const link = (change: Search, path = "/dashboard/bookings") => {
    const next = new URLSearchParams();
    for (const [key, value] of Object.entries({ zeit: view, host, suche: query, ...change })) if (value) next.set(key, value);
    return `${path}?${next}`;
  };
  const tab = (to: View, label: string, count = 0) => (
    <WarmLink
      href={link({ zeit: to })}
      aria-current={view === to ? "page" : undefined}
      className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold sm:px-4 ${view === to ? "bg-surface text-ink shadow-sm" : "text-soft hover:text-ink"}`}
    >
      {label}
      {count > 0 && <span className="badge bg-warn-wash px-2 text-warn">{count}</span>}
    </WarmLink>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">Buchungen</h1>
        <div className="flex flex-wrap gap-2">
          {manager && bookings.length > 0 && (
            <a className="btn-secondary" href={link({}, "/dashboard/bookings/export")} download title="Alle Buchungen dieser Auswahl als CSV für Excel">
              <Icon name="download" className="h-4 w-4" />
              Als Tabelle laden
            </a>
          )}
          <WarmLink href="/dashboard/bookings/neu" className="btn">
            <Icon name="plus" className="h-4 w-4" />
            Termin eintragen
          </WarmLink>
        </div>
      </div>
      {params.uebergeben && <Done>Der Termin ist übergeben. Alle Beteiligten bekommen eine E-Mail.</Done>}
      {done && <Done><Change booking={done} moved={!!params.verschoben} timeZone={user.timeZone} /></Done>}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex rounded-xl bg-line/70 p-1">
          {tab("kommend", "Kommend")}
          {(requests > 0 || withRequests > 0 || view === "anfragen") && tab("anfragen", "Anfragen", requests)}
          {tab("vergangen", "Vergangen")}
        </div>
        <BookingFilter view={view} host={host} hosts={hosts.length > 1 ? hosts.map((h) => ({ id: h.id, name: h.name ?? h.email ?? "Ohne Namen" })) : []} query={query} />
      </div>

      <BookingDays bookings={bookings} timeZone={user.timeZone} onlyHost={manager ? undefined : user.id} loneHost={loneHost} />
      {bookings.length === 0 && (
        <p className="card text-soft">
          {query || host ? "Dazu wurde nichts gefunden." : NOTHING[view]}
        </p>
      )}
      {found.length > limit && limit < MAX_ROWS && (
        <div className="text-center">
          <WarmLink href={link({ anzahl: String(limit + PAGE) })} scroll={false} className="btn-secondary">Weitere anzeigen</WarmLink>
        </div>
      )}
    </div>
  );
}

const Done = ({ children }: { children: React.ReactNode }) => (
  <p role="status" className="flex items-start gap-2 rounded-xl bg-good-wash px-4 py-3 text-sm font-medium text-good [overflow-wrap:anywhere]">
    <Icon name="check" className="h-5 w-5" />
    <span className="min-w-0">{children}</span>
  </p>
);

type Changed = { startTime: Date; eventType: { title: string }; attendees: { id: string; name: string; email: string | null; isGuest: boolean }[] };

/** Zum Vorlesen am Telefon: was jetzt gilt und ob der Kunde davon Post bekommt */
function Change({ booking, moved, timeZone }: { booking: Changed; moved: boolean; timeZone: string }) {
  const customer = booking.attendees.find((a) => !a.isGuest) ?? booking.attendees[0];
  if (!customer) return "Der Termin ist gespeichert.";
  return (
    <>
      {booking.eventType.title} mit {customer.name} {moved ? "ist jetzt" : "steht"} am {formatDateTime(booking.startTime, timeZone)}{moved ? "" : " im Kalender"}.{" "}
      {!customer.email ? "Ohne E-Mail-Adresse geht keine Nachricht raus." : mailEnabled() && `Die ${moved ? "neue Zeit" : "Bestätigung"} geht an ${customer.email}.`}{" "}
      <WarmLink href={`/dashboard/kunden/${customer.id}`} className="underline underline-offset-4">Alle Termine mit {customer.name}</WarmLink>
    </>
  );
}
