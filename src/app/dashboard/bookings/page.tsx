import { BookingFilter } from "@/components/dashboard/BookingFilter";
import { BookingRow, groupBookingsByDay } from "@/components/dashboard/BookingRow";
import { Icon } from "@/components/ui/Icon";
import { WarmLink } from "@/components/ui/WarmLink";
import { bookingsWhere, readBookingFilter } from "@/lib/bookingFilter";
import { db } from "@/lib/db";
import { canManage, requireMember } from "@/lib/session";

export const metadata = { title: "Buchungen" };

type Search = { host?: string; zeit?: string; suche?: string; anzahl?: string };
const PAGE = 50;
const MAX = 500;

export default async function BookingsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { org, user, membership } = await requireMember();
  const params = await searchParams;
  const filter = readBookingFilter(params);
  const { past, host, query } = filter;
  const limit = Math.min(MAX, Math.max(PAGE, Math.floor(Number(params.anzahl)) || PAGE));
  const manager = canManage(membership.role);

  const [found, hosts] = await Promise.all([
    db.booking.findMany({
      where: bookingsWhere(org.id, filter),
      include: { attendees: true, eventType: { select: { title: true } }, host: { select: { name: true, email: true } } },
      orderBy: { startTime: past ? "desc" : "asc" },
      take: limit + 1,
    }),
    db.user.findMany({
      where: { memberships: { some: { organizationId: org.id } } },
      select: { id: true, name: true, email: true },
      orderBy: { name: "asc" },
    }),
  ]);
  const bookings = found.slice(0, limit);

  const link = (change: Search, path = "/dashboard/bookings") => {
    const next = new URLSearchParams();
    for (const [key, value] of Object.entries({ zeit: past ? "vergangen" : "kommend", host, suche: query, ...change })) if (value) next.set(key, value);
    return `${path}?${next}`;
  };
  const tab = (active: boolean) =>
    `rounded-lg px-4 py-2 text-sm font-semibold ${active ? "bg-surface text-ink shadow-sm" : "text-soft hover:text-ink"}`;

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
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex rounded-xl bg-line/70 p-1">
          <WarmLink href={link({ zeit: "kommend" })} aria-current={!past ? "page" : undefined} className={tab(!past)}>Kommend</WarmLink>
          <WarmLink href={link({ zeit: "vergangen" })} aria-current={past ? "page" : undefined} className={tab(past)}>Vergangen</WarmLink>
        </div>
        <BookingFilter past={past} host={host} hosts={hosts.length > 1 ? hosts.map((h) => ({ id: h.id, name: h.name ?? h.email ?? "Ohne Namen" })) : []} query={query} />
      </div>

      {groupBookingsByDay(bookings, user.timeZone).map((g) => (
        <section key={g.day}>
          <h2 className="mb-2 text-sm font-semibold text-soft">{g.label}</h2>
          <div className="card divide-y divide-line p-0">
            {g.bookings.map((b) => (
              <BookingRow
                key={b.id}
                booking={b}
                timeZone={user.timeZone}
                details
                editable={manager || b.hostId === user.id || b.coHostIds.includes(user.id)}
              />
            ))}
          </div>
        </section>
      ))}
      {bookings.length === 0 && (
        <p className="card text-soft">
          {query || host ? "Dazu wurde nichts gefunden." : past ? "Noch keine vergangenen Termine." : "Zurzeit sind keine Termine gebucht."}
        </p>
      )}
      {found.length > limit && limit < MAX && (
        <div className="text-center">
          <WarmLink href={link({ anzahl: String(limit + PAGE) })} scroll={false} className="btn-secondary">Weitere anzeigen</WarmLink>
        </div>
      )}
    </div>
  );
}
