import { at, noteBooking } from "@/lib/activity";
import { collides } from "@/lib/availability";
import { bookingsSharing, cleanupJobs, closeMoveRequests, enterInCalendar, giveBackTurn, hostsOf, mailJobsForAll, movedJobs, seatsJob, type BookingDetails } from "@/lib/bookingEffects";
import type { Actor } from "@/lib/bookingMails";
import { forgetBusy } from "@/lib/busyCache";
import { placeOf, updateCalendarEvent } from "@/lib/calendar";
import { db } from "@/lib/db";
import { calendarBusyUntil, sharing, takenIn } from "@/lib/group";
import { bookingPayload } from "@/lib/integrations/webhooks";
import { enqueue, enqueueAndRun, runSoon, webhookJobs } from "@/lib/jobs";
import { lock } from "@/lib/lock";
import { atAnyTime, eventTimeZone, getSlotsForEventType, loadEventTypeById, occupancy, standIn, type LoadedEventType, type MovedBooking } from "@/lib/slots";
import { CustomerError } from "@/lib/texts/errors";
import { both } from "@/lib/texts/team";

/** Was Gastgeber mit einem Gruppentermin als Ganzem tun: für alle absagen oder für alle verschieben. */

/** Sagt den Termin für alle ab. `booking` ist irgendeine seiner Buchungen. */
export async function cancelGroup(booking: BookingDetails, { by, reason }: { by: Actor; reason?: string }) {
  if (booking.startTime <= new Date()) throw new CustomerError((tx) => tx.bookingStarted);
  const cancelReason = reason?.trim() || null;
  const change = { status: "CANCELLED" as const, cancelledAt: new Date(), cancelReason, closedBy: "HOST" as const };
  const hosts = await hostsOf(booking);
  const jobIds = await db.$transaction(async (tx) => {
    await lock(tx, booking.eventTypeId);
    const bookings = await bookingsSharing(booking, tx);
    const [first] = bookings;
    // Jemand anderes war schneller
    if (!first) return null;
    await tx.booking.updateMany({ where: { id: { in: bookings.map((b) => b.id) } }, data: change });
    await giveBackTurn(tx, first);
    for (const b of bookings) await closeMoveRequests(tx, b, "HOST");
    const cancelled = bookings.map((b) => ({ ...b, ...change }));
    return enqueue(tx, booking.organizationId, [
      ...cleanupJobs(first),
      ...mailJobsForAll(cancelled, hosts, { type: "cancelled", by, reason: cancelReason ?? undefined }),
      ...(await webhookJobs(tx, booking.organizationId, cancelled.map((b) => ({ event: "booking.cancelled", data: bookingPayload(b) })))),
    ]);
  });
  if (!jobIds) return;
  for (const { id } of hosts) forgetBusy(id);
  await runSoon(jobIds);
  await noteBooking(booking, by, both(`hat den Termin am ${at(booking.startTime)} für alle abgesagt`, `cancelled the appointment on ${at(booking.startTime)} for everyone`));
}

/** Der Meeting-Typ mit genau den Gastgebern, die diesen Termin halten. Dazukommen lässt sich beim Verschieben nirgends, deshalb ohne Plätze. */
export async function typeForGroup(booking: BookingDetails): Promise<LoadedEventType | null> {
  const et = await loadEventTypeById(booking.eventTypeId, { forTeam: true });
  if (!et) return null;
  const hostIds = [booking.hostId, ...booking.coHostIds];
  const users = await db.user.findMany({ where: { id: { in: hostIds } }, include: { schedule: true } });
  const hosts = hostIds.flatMap((id) => users.find((u) => u.id === id) ?? []).map((u) => standIn(u, et.id));
  const durationMin = Math.round((booking.endTime.getTime() - booking.startTime.getTime()) / 60_000);
  return { ...et, timeZone: eventTimeZone(et), hosts, durationMin, moreDurations: [], seats: 1, mode: hosts.length > 1 ? "COLLECTIVE" : "SINGLE" };
}

/** Der ganze Gruppentermin als „wird gerade verschoben“ */
export const movedGroup = (b: BookingDetails): MovedBooking => ({
  id: b.id,
  people: 1,
  wholeGroup: b.groupId ?? undefined,
  hostIds: [b.hostId, ...b.coHostIds],
  start: b.startTime,
  end: b.endTime,
  eventId: b.googleEventId,
  uid: b.calendarUid,
});

/**
 * Verschiebt den Termin für alle auf eine beliebige freie Zeit. Buchungen, Links und Videokonferenz bleiben dieselben, im
 * Kalender ändert sich nur die Zeit des Eintrags.
 */
export async function moveGroup(booking: BookingDetails, start: Date, by: Actor) {
  const { startTime, endTime, eventTypeId, organizationId } = booking;
  if (startTime <= new Date()) throw new CustomerError((tx) => tx.bookingOver);
  if (startTime.getTime() === start.getTime()) throw new CustomerError((tx) => tx.sameTime);
  const usual = await typeForGroup(booking);
  if (!usual?.hosts.length) throw new CustomerError((tx) => tx.eventTypeGone, 404);
  const et = atAnyTime(usual);
  const hostIds = et.hosts.map((h) => h.userId);
  const end = new Date(start.getTime() + endTime.getTime() - startTime.getTime());
  const free = await getSlotsForEventType(et, start, end, { moved: movedGroup(booking) });
  if (!free.some((s) => s.start.getTime() === start.getTime())) {
    hostIds.forEach(forgetBusy);
    throw new CustomerError((tx) => tx.taken, 409);
  }

  const changed = () => new CustomerError((tx) => tx.bookingChanged, 409);
  const everyone = { ...sharing(booking), status: "CONFIRMED" as const };
  // Zuerst gehört die neue Zeit der Gruppe, dann zieht der Kalender nach. Wer in diesem Moment dazukommt, wartet so lange.
  await db.$transaction(async (tx) => {
    await lock(tx, eventTypeId, hostIds);
    const booked = await occupancy(et, hostIds, start, end, { ignoreGroup: booking.groupId ?? undefined, client: tx });
    if ([...booked.values()].some(({ busy }) => collides({ start, end }, busy))) throw new CustomerError((tx) => tx.justTaken, 409);
    const { count } = await tx.booking.updateMany({
      where: { ...everyone, startTime, endTime, hostId: booking.hostId, googleEventId: booking.googleEventId, OR: [{ calendarBusyUntil: null }, { calendarBusyUntil: { lt: new Date() } }] },
      data: { startTime: start, endTime: end, calendarBusyUntil: calendarBusyUntil() },
    });
    if (!count) throw changed();
  });

  const place = placeOf(booking);
  const timeZone = booking.host.timeZone;
  const before = await takenIn(db, booking);
  let entry: Awaited<ReturnType<typeof enterInCalendar>> | undefined;
  let inCalendar = false;
  let jobIds: number[];
  try {
    inCalendar = !!place && (await updateCalendarEvent(place, { time: { start, end, timeZone } }));
    if (place && !inCalendar) {
      // Den Eintrag hat jemand gelöscht. Das Zoom-Meeting gibt es noch, es gilt auch zur neuen Zeit.
      const zoom = booking.zoomMeetingId && booking.meetingUrl ? { meetingId: booking.zoomMeetingId, joinUrl: booking.meetingUrl } : undefined;
      entry = await enterInCalendar({ ...booking, startTime: start, endTime: end }, { zoom });
    }
    jobIds = await db.$transaction(async (tx) => {
      await lock(tx, eventTypeId);
      await tx.booking.updateMany({ where: { ...everyone, startTime: start }, data: { ...entry, calendarGoneAt: null, calendarGoneMailedAt: null, calendarBusyUntil: null } });
      const bookings = await bookingsSharing(booking, tx);
      // Inzwischen haben alle abgesagt, dabei wurde der bisherige Eintrag schon gelöscht
      if (!bookings.length) return enqueue(tx, organizationId, entry ? cleanupJobs({ ...booking, ...entry }) : []);
      const jobs = await movedJobs(tx, bookings, startTime, { by });
      return enqueue(tx, organizationId, [...jobs, ...(entry && (await takenIn(tx, booking)) !== before ? [seatsJob(booking.groupId!, { endTime: end })] : [])]);
    });
  } catch (err) {
    await db.booking.updateMany({ where: { ...everyone, startTime: start }, data: { startTime, endTime, calendarBusyUntil: null } });
    // Auch wenn nur die Antwort ausblieb: Stünde dort die neue Zeit, übernähme sie der Abgleich nach ein paar Minuten
    if (place && !entry) await updateCalendarEvent(place, { time: { start: startTime, end: endTime, timeZone } }).catch((e) => console.error("[gruppe] Zeit im Kalender nicht zurückgesetzt", e));
    if (entry) await enqueueAndRun(organizationId, cleanupJobs({ ...booking, ...entry, zoomMeetingId: null }));
    if (err instanceof CustomerError) throw err;
    console.error("[gruppe] Termin konnte nicht verschoben werden", err);
    throw new CustomerError((tx) => tx.calendarFailed, 502);
  }
  hostIds.forEach(forgetBusy);
  await runSoon(jobIds);
  await noteBooking(booking, by, both(`hat den Termin vom ${at(startTime)} auf den ${at(start)} verschoben`, `moved the appointment from ${at(startTime)} to ${at(start)}`));
}
