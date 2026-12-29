import Link from "next/link";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/mail";
import { negotiationAvailable, type TranscriptEntry } from "@/lib/negotiation/agent";
import { canManage, requireMember } from "@/lib/session";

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
  const { org, user, membership } = await requireMember();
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
  // Muss der Gastgeber noch zusagen, ist erst eine Anfrage entstanden
  const pending = await db.booking.findMany({ where: { id: { in: negotiations.flatMap((n) => n.bookingId ?? []) }, status: "PENDING" }, select: { id: true } });
  const requested = new Set(pending.map((b) => b.id));
  return (
    <div className="space-y-6">
      <h1 className="page-title">Verhandlungen</h1>
      {!negotiationAvailable() && (
        <p className="rounded-lg bg-warn-wash p-3 text-sm text-warn">
          Die KI-Verhandlung ist auf diesem Server nicht eingerichtet (ANTHROPIC_API_KEY fehlt).
        </p>
      )}
      <p className="text-sm text-soft">
        Hier siehst du, wie der KI-Assistent mit Kunden Alternativen ausgehandelt hat. Aktivieren lässt sich die Verhandlung
        pro Meeting-Typ.
      </p>
      <div className="space-y-3">
        {negotiations.map((n) => {
          const [label, cls] = n.bookingId && requested.has(n.bookingId) ? REQUESTED : STATUS[n.status];
          const transcript = n.transcript as unknown as TranscriptEntry[];
          return (
            <details key={n.id} className="card p-0">
              <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-6 py-4">
                <span>
                  <span className="font-medium">{n.customerName}</span>
                  <span className="text-sm text-muted"> · {n.eventType.title} · {formatDateTime(n.updatedAt, user.timeZone)}</span>
                </span>
                <span className={`badge ${cls}`}>{label}</span>
              </summary>
              <div className="space-y-2 border-t border-line px-6 py-4 text-sm">
                {transcript.map((e, i) => (
                  <p key={i} className={e.role === "system" ? "text-xs text-muted" : ""}>
                    <span className="font-medium">{e.role === "customer" ? n.customerName : e.role === "assistant" ? "KI-Assistent" : "System"}:</span>{" "}
                    {e.text}
                  </p>
                ))}
                {n.status === "AWAITING_APPROVAL" && n.approvalToken && (
                  <Link href={`/verhandlung/freigabe/${n.approvalToken}`} className="btn mt-2">Freigabe prüfen</Link>
                )}
              </div>
            </details>
          );
        })}
        {negotiations.length === 0 && <p className="text-muted">Noch keine Verhandlungen.</p>}
      </div>
    </div>
  );
}
