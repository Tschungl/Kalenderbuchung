import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { BookingRow, groupBookingsByDay } from "@/components/dashboard/BookingRow";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { Icon } from "@/components/ui/Icon";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/mail";
import { canManage, requireMember } from "@/lib/session";
import { cancelBookingFromDashboard } from "../actions";

export const metadata = { title: "Buchungen" };

type Search = { host?: string; zeit?: string; suche?: string; anzahl?: string };
const PAGE = 50;
const MAX = 500;

export default async function BookingsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { org, user, membership } = await requireMember();
  const { host = "", zeit = "kommend", suche = "", anzahl } = await searchParams;
  const past = zeit === "vergangen";
  const limit = Math.min(MAX, Math.max(PAGE, Number(anzahl) || PAGE));
  const query = suche.trim().slice(0, 100);
  const now = new Date();

  const where: Prisma.BookingWhereInput = {
    organizationId: org.id,
    endTime: past ? { lt: now } : { gte: now },
    ...(host ? { hostId: host } : {}),
    ...(query
      ? {
          attendees: {
            some: { OR: [{ name: { contains: query, mode: "insensitive" } }, { email: { contains: query, mode: "insensitive" } }] },
          },
        }
      : {}),
  };
  const [found, hosts] = await Promise.all([
    db.booking.findMany({
      where,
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

  const link = (change: Search) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries({ zeit, host, suche: query, ...change })) if (value) params.set(key, value);
    return `/dashboard/bookings?${params}`;
  };
  const tab = (active: boolean) =>
    `rounded-lg px-4 py-2 text-sm font-semibold ${active ? "bg-surface text-ink shadow-sm" : "text-soft hover:text-ink"}`;

  return (
    <div className="space-y-6">
      <h1 className="page-title">Buchungen</h1>
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex rounded-xl bg-line/70 p-1">
          <Link href={link({ zeit: "kommend" })} aria-current={!past ? "page" : undefined} className={tab(!past)}>Kommend</Link>
          <Link href={link({ zeit: "vergangen" })} aria-current={past ? "page" : undefined} className={tab(past)}>Vergangen</Link>
        </div>
        <form className="flex flex-1 flex-wrap gap-2 sm:justify-end" action="/dashboard/bookings">
          <input type="hidden" name="zeit" value={zeit} />
          {hosts.length > 1 && (
            <select name="host" defaultValue={host} aria-label="Gastgeber" className="input w-auto">
              <option value="">Alle Gastgeber</option>
              {hosts.map((h) => (
                <option key={h.id} value={h.id}>{h.name ?? h.email}</option>
              ))}
            </select>
          )}
          <input type="search" name="suche" defaultValue={query} placeholder="Name oder E-Mail" aria-label="Kunden suchen" className="input w-48 flex-1 sm:flex-none" />
          <button className="btn-secondary" aria-label="Filtern und suchen">
            <Icon name="search" className="h-4 w-4" />
          </button>
        </form>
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
                showHost
                action={
                  !past && (b.hostId === user.id || canManage(membership.role)) ? (
                    <ConfirmButton
                      action={cancelBookingFromDashboard.bind(null, b.id)}
                      label="Absagen"
                      className="btn-secondary btn-sm"
                      title="Termin absagen?"
                      text={`${b.eventType.title} mit ${b.attendees.find((a) => !a.isGuest)?.name ?? "dem Kunden"} am ${formatDateTime(b.startTime, user.timeZone)}. Der Termin wird auch aus den Kalendern gelöscht.`}
                      confirmLabel="Termin absagen"
                    />
                  ) : undefined
                }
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
          <Link href={link({ anzahl: String(limit + PAGE) })} scroll={false} className="btn-secondary">Weitere anzeigen</Link>
        </div>
      )}
    </div>
  );
}
