import { BookingFilter } from "@/components/dashboard/BookingFilter";
import { BookingDays } from "@/components/dashboard/BookingRow";
import { Icon } from "@/components/ui/Icon";
import { WarmLink } from "@/components/ui/WarmLink";
import { MAX_ROWS, PAGE, ROW_DETAILS, bookingsWhere, openRequests, readBookingFilter, readLimit, type View } from "@/lib/bookingFilter";
import { db } from "@/lib/db";
import { accessOf, canManage, requireMember } from "@/lib/session";

export const metadata = { title: "Buchungen" };

const NOTHING: Record<View, string> = {
  kommend: "Zurzeit sind keine Termine gebucht.",
  vergangen: "Noch keine vergangenen Termine.",
  anfragen: "Keine offenen Anfragen.",
};

type Search = { host?: string; zeit?: string; suche?: string; anzahl?: string; /** Gerade wurde ein Termin übergeben */ uebergeben?: string };

export default async function BookingsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const ctx = await requireMember();
  const { org, user, membership, hasColleagues } = ctx;
  const access = accessOf(ctx);
  const params = await searchParams;
  const filter = readBookingFilter(params);
  const { view, host, query } = filter;
  const limit = readLimit(params.anzahl);
  const manager = canManage(membership.role);

  const [found, hosts, requests, withRequests] = await Promise.all([
    db.booking.findMany({
      where: bookingsWhere(access, filter),
      include: ROW_DETAILS,
      orderBy: { startTime: view === "vergangen" ? "desc" : "asc" },
      take: limit + 1,
    }),
    access.onlyHost
      ? []
      : db.user.findMany({
          where: { memberships: { some: { organizationId: org.id } } },
          select: { id: true, name: true, email: true },
          orderBy: { name: "asc" },
        }),
    db.booking.count({ where: openRequests(access) }),
    db.eventType.count({ where: { organizationId: org.id, archivedAt: null, requiresConfirmation: true } }),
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
        {manager && bookings.length > 0 && (
          <a className="btn-secondary btn-sm" href={link({}, "/dashboard/bookings/export")} download title="Alle Buchungen dieser Auswahl als CSV für Excel">
            <Icon name="download" className="h-4 w-4" />
            Als Tabelle laden
          </a>
        )}
      </div>
      {params.uebergeben && (
        <p role="status" className="flex items-start gap-2 rounded-xl bg-good-wash px-4 py-3 text-sm font-medium text-good">
          <Icon name="check" className="h-5 w-5" />
          Der Termin ist übergeben. Alle Beteiligten bekommen eine E-Mail.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex rounded-xl bg-line/70 p-1">
          {tab("kommend", "Kommend")}
          {(requests > 0 || withRequests > 0 || view === "anfragen") && tab("anfragen", "Anfragen", requests)}
          {tab("vergangen", "Vergangen")}
        </div>
        <BookingFilter view={view} host={host} hosts={hosts.length > 1 ? hosts.map((h) => ({ id: h.id, name: h.name ?? h.email ?? "Ohne Namen" })) : []} query={query} />
      </div>

      <BookingDays bookings={bookings} timeZone={user.timeZone} onlyHost={manager ? undefined : user.id} hasColleagues={hasColleagues} />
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
