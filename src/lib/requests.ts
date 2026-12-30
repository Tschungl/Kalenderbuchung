import type { ClosedBy, Prisma } from "@prisma/client";
import { BOOKING_DETAILS, closeRequest, complete, hostsOf, leaveTurn, mailJobs, unchanged, type BookingDetails } from "@/lib/bookingEffects";
import type { Actor } from "@/lib/bookingMails";
import { getBusyCached } from "@/lib/busyCache";
import { db } from "@/lib/db";
import { requestDeadline, requestReminderAt } from "@/lib/deadline";
import { cutOut } from "@/lib/ignoredEvent";
import { bookingPayload } from "@/lib/integrations/webhooks";
import { enqueue, runSoon, webhookJobs } from "@/lib/jobs";
import { lock } from "@/lib/lock";
import { CustomerError } from "@/lib/texts/errors";

/**
 * Anfragen: Bei Meeting-Typen mit Bestätigung reserviert eine Buchung erst einmal nur die Zeit. In die Kalender
 * kommt der Termin, sobald ein Gastgeber zusagt. Antwortet niemand, verfällt die Anfrage (siehe requestDeadline).
 */

const changed = () => new CustomerError((tx) => tx.requestChanged, 409);

/** Der feste Termin, den eine Anfrage verschieben soll. Er gilt, bis jemand zusagt. */
export async function originalOf(request: BookingDetails, client: Prisma.TransactionClient = db) {
  if (!request.rescheduledFromId) return null;
  return client.booking.findFirst({ where: { id: request.rescheduledFromId, status: "CONFIRMED" }, include: BOOKING_DETAILS });
}

export const findRequest = (where: Prisma.BookingWhereUniqueInput) => db.booking.findUnique({ where, include: BOOKING_DETAILS });

/** Sagt zu: Der Termin kommt in die Kalender, und alle Beteiligten bekommen die Bestätigung. */
export async function confirmRequest(request: BookingDetails, by?: Partial<Actor>) {
  if (request.status !== "PENDING") throw changed();
  if (request.startTime <= new Date()) throw new CustomerError((tx) => tx.timeOver, 409);
  const replaces = (await originalOf(request)) ?? undefined;
  // Den bisherigen Termin verschiebt in diesem Moment jemand anderes, oder er wird abgesagt. Damit erledigt sich die Anfrage.
  if (request.rescheduledFromId && !replaces) throw changed();
  await db.$transaction(async (tx) => {
    if (replaces?.groupId) await lock(tx, replaces.eventTypeId);
    // Wie beim Absagen: erst der bisherige Termin, dann die Anfrage. Andersherum könnten beide aufeinander warten.
    const moved = replaces && (await tx.booking.updateMany({ where: unchanged(replaces), data: { status: "CANCELLED", cancelledAt: new Date() } }));
    if (moved?.count === 0) throw changed();
    // Die Zeit gehört zur Bedingung: Bestätigt wird nur, was der Gastgeber gesehen hat
    const { count } = await tx.booking.updateMany({ where: { id: request.id, status: "PENDING", startTime: request.startTime }, data: { status: "CONFIRMED" } });
    if (!count) throw changed();
    if (replaces && replaces.hostId !== request.hostId) await leaveTurn(tx, replaces);
  });
  return complete({ ...request, status: "CONFIRMED" }, {
    replaces,
    approvedBy: by ?? {},
    // Ist der Kalender gerade nicht erreichbar, bleibt die Anfrage offen
    undo: () =>
      db.$transaction([
        db.booking.updateMany({ where: { id: request.id, status: "CONFIRMED" }, data: { status: "PENDING" } }),
        ...(replaces ? [db.booking.update({ where: { id: replaces.id }, data: { status: "CONFIRMED", cancelledAt: null } })] : []),
      ]),
  });
}

/** Aus der Anfrage wird nichts: abgelehnt, zurückgezogen oder nicht rechtzeitig beantwortet. */
export async function declineRequest(request: BookingDetails, { closedBy, by, reason }: { closedBy: ClosedBy; by?: Partial<Actor>; reason?: string }) {
  if (request.status !== "PENDING") throw changed();
  const cancelReason = reason?.trim() || null;
  const declined = { ...request, status: "DECLINED" as const, cancelledAt: new Date(), closedBy, cancelReason };
  const [hosts, original] = await Promise.all([hostsOf(request), originalOf(request)]);
  const jobIds = await db.$transaction(async (tx) => {
    if (!(await closeRequest(tx, request, { closedBy, cancelReason }))) throw changed();
    return enqueue(tx, request.organizationId, [
      ...mailJobs(declined, hosts, { type: "declined", closedBy, by, reason: cancelReason ?? undefined, previousStart: original?.startTime }),
      ...(await webhookJobs(tx, request.organizationId, [{ event: "booking.declined", data: bookingPayload(declined) }])),
    ]);
  });
  await runSoon(jobIds);
  return declined;
}

/** Namen der Gastgeber, bei denen zur angefragten Zeit inzwischen etwas anderes im Kalender steht. */
export async function busyHosts(request: BookingDetails): Promise<string[]> {
  const { startTime, endTime } = request;
  const [hosts, original] = await Promise.all([hostsOf(request), originalOf(request)]);
  // Immer der ganze Monat: So teilen sich mehrere Anfragen in einer Liste eine Abfrage
  const month = (offset: number) => new Date(Date.UTC(startTime.getUTCFullYear(), startTime.getUTCMonth() + offset, 1));
  const busy = await Promise.all(
    hosts.map(async (host) => {
      // Ist der Kalender nicht erreichbar, scheitert erst die Zusage, mit einer Meldung
      const taken = await getBusyCached(host.id, month(0), month(1)).catch(() => []);
      const others = original ? cutOut(taken, { start: original.startTime, end: original.endTime }) : taken;
      return others.some((b) => b.start < endTime && b.end > startTime) ? (host.name ?? host.email ?? "einem Gastgeber") : null;
    }),
  );
  return busy.filter((name) => name !== null);
}

type Waiting = Pick<BookingDetails, "createdAt" | "startTime" | "requestRemindedAt">;
const isLate = (request: Waiting, now: Date) => requestDeadline(request) <= now;
const needsReminder = (request: Waiting, now: Date) => !request.requestRemindedAt && requestReminderAt(request) <= now;

/**
 * Erinnert Gastgeber an offene Anfragen und schließt, was niemand rechtzeitig beantwortet hat. Liefert die Anzahl.
 * Ohne Angabe für alle Organisationen.
 */
export async function settleRequests({ organizationId, now = new Date() }: { organizationId?: string; now?: Date } = {}) {
  const open = await db.booking.findMany({ where: { status: "PENDING", organizationId }, select: { id: true, createdAt: true, startTime: true, requestRemindedAt: true } });
  let settled = 0;
  for (const { id } of open.filter((r) => isLate(r, now) || needsReminder(r, now))) {
    try {
      // Vielleicht hat in der Zwischenzeit jemand geantwortet oder der Kunde eine andere Zeit gewählt
      const request = await findRequest({ id, status: "PENDING" });
      if (!request) continue;
      if (isLate(request, now)) await declineRequest(request, { closedBy: "TIMEOUT" });
      else if (!needsReminder(request, now) || !(await remindHosts(request, now))) continue;
      settled++;
    } catch (err) {
      if (!(err instanceof CustomerError)) console.error(`[anfragen] ${id} nicht bearbeitet`, err);
    }
  }
  return settled;
}

async function remindHosts(request: BookingDetails, now: Date) {
  const [hosts, original] = await Promise.all([hostsOf(request), originalOf(request)]);
  const jobIds = await db.$transaction(async (tx) => {
    // Eine andere App-Instanz war vielleicht schneller
    const { count } = await tx.booking.updateMany({ where: { id: request.id, status: "PENDING", requestRemindedAt: null }, data: { requestRemindedAt: now } });
    return count ? enqueue(tx, request.organizationId, mailJobs(request, hosts, { type: "openRequest", previousStart: original?.startTime })) : null;
  });
  if (jobIds) await runSoon(jobIds);
  return !!jobIds;
}
