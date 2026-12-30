import Link from "next/link";
import { Avatar } from "@/components/ui/Avatar";
import { Icon } from "@/components/ui/Icon";
import { WarmLink } from "@/components/ui/WarmLink";
import { visibleBookings } from "@/lib/bookingFilter";
import { db } from "@/lib/db";
import { dateFormat } from "@/lib/format";
import { negotiationAvailable, type TranscriptEntry } from "@/lib/negotiation/agent";
import { accessOf, canManage, requireMember } from "@/lib/session";

const STATUS = {
  OPEN: ["läuft", "bg-accent-wash text-accent-text"],
  AWAITING_APPROVAL: ["wartet auf Freigabe", "bg-warn-wash text-warn"],
  BOOKED: ["gebucht", "bg-good-wash text-good"],
  DECLINED: ["abgelehnt", "bg-bad-wash text-bad"],
  CLOSED: ["beendet", "bg-raised text-soft"],
} as const;

const REQUESTED = ["angefragt", "bg-warn-wash text-warn"] as const;

export const metadata = { title: "Verhandlungen" };

export default async function NegotiationsPage() {
  const ctx = await requireMember();
  const { org, user, membership } = ctx;
  const negotiations = await db.negotiation.findMany({
    where: {
      organizationId: org.id,
      anonymizedAt: null,
      // Gespräche und Freigaben gehen nur die Gastgeber des Meeting-Typs und die Verwaltung etwas an
      ...(canManage(membership.role) ? {} : { eventType: { hosts: { some: { userId: user.id } } } }),
    },
    select: {
      id: true, status: true, bookingId: true, customerName: true, updatedAt: true, transcript: true, approvalToken: true,
      eventType: { select: { title: true } },
    },
    orderBy: { updatedAt: "desc" },
    take: 50,
  });
  const bookings = await db.booking.findMany({
    where: { AND: [visibleBookings(accessOf(ctx)), { id: { in: negotiations.flatMap((n) => n.bookingId ?? []) } }] },
    select: { id: true, status: true },
  });
  const statusOf = new Map(bookings.map((b) => [b.id, b.status]));
  const time = dateFormat("de-DE", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", timeZone: user.timeZone });
  return (
    <div className="space-y-6">
      <header>
        <h1 className="page-title">Verhandlungen</h1>
        <p className="mt-2 max-w-prose text-soft">
          Passt einem Kunden keine Zeit, sucht der KI-Assistent im Gespräch eine andere. Hier liest du mit und gibst Ausnahmen frei. Einschalten
          lässt er sich bei jedem <Link href="/dashboard" className="link">Meeting-Typ</Link>.
        </p>
      </header>
      {!negotiationAvailable() && (
        <p className="rounded-lg bg-warn-wash p-3 text-sm text-warn">
          Der KI-Assistent ist auf diesem Server nicht eingerichtet (ANTHROPIC_API_KEY fehlt).
        </p>
      )}
      {negotiations.length === 0 && <p className="card text-soft">Noch keine Gespräche.</p>}
      <div className="space-y-3">
        {negotiations.map((n) => {
          const booking = n.bookingId ? statusOf.get(n.bookingId) : undefined;
          // Muss der Gastgeber noch zusagen, ist erst eine Anfrage entstanden
          const [label, color] = booking === "PENDING" ? REQUESTED : STATUS[n.status];
          const waiting = n.status === "AWAITING_APPROVAL" && n.approvalToken;
          return (
            <details key={n.id} open={!!waiting} className="card group p-0">
              <summary className="flex list-none items-center gap-3 p-4 [&::-webkit-details-marker]:hidden">
                <Avatar name={n.customerName} className="h-10 w-10 text-sm" />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-semibold [overflow-wrap:anywhere]">{n.customerName}</span>
                    <span className={`badge ${color}`}>{label}</span>
                  </span>
                  <span className="mt-0.5 block text-sm text-muted">{n.eventType.title}, {time.format(n.updatedAt)}</span>
                </span>
                <Icon name="down" className="h-5 w-5 text-muted transition-transform group-open:rotate-180" />
              </summary>
              <div className="space-y-4 border-t border-line p-4">
                <ol className="max-w-2xl space-y-3">
                  {(n.transcript as unknown as TranscriptEntry[]).map((entry, i) =>
                    entry.role === "system" ? (
                      <li key={i} className="px-4 py-1 text-center text-sm text-muted">{entry.text}</li>
                    ) : (
                      <li key={i} className={`chat-bubble ${entry.role === "customer" ? "bg-raised" : "ml-auto bg-accent-wash"}`}>
                        <span className="block text-xs text-soft">{entry.role === "customer" ? n.customerName : "KI-Assistent"}, {time.format(new Date(entry.at))}</span>
                        {entry.text}
                      </li>
                    ),
                  )}
                </ol>
                {(waiting || booking) && (
                  <p className="flex flex-wrap gap-2">
                    {waiting && <Link href={`/verhandlung/freigabe/${n.approvalToken}`} className="btn">Freigabe prüfen</Link>}
                    {booking && <WarmLink href={`/dashboard/bookings/${n.bookingId}`} className="btn-secondary">{booking === "PENDING" ? "Anfrage ansehen" : "Termin ansehen"}</WarmLink>}
                  </p>
                )}
              </div>
            </details>
          );
        })}
      </div>
    </div>
  );
}
