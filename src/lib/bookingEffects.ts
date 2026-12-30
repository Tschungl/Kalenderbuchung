import { randomUUID } from "crypto";
import type { BookingStatus, ClosedBy, Prisma } from "@prisma/client";
import { appUrl } from "@/lib/appUrl";
import { rankRoundRobin } from "@/lib/availability";
import { bookingMails, type Actor, type BookingEvent } from "@/lib/bookingMails";
import { forgetBusy } from "@/lib/busyCache";
import { createCalendarEvent } from "@/lib/calendar";
import { planConference, type ConferencePlan } from "@/lib/conference";
import { db } from "@/lib/db";
import { answerLines, parseIntake, readAnswers } from "@/lib/intake";
import { bookingPayload } from "@/lib/integrations/webhooks";
import { enqueue, enqueueAndRun, runSoon, webhookJobs, type NewJob } from "@/lib/jobs";
import { CustomerError } from "@/lib/texts/errors";
import { mailTexts } from "@/lib/texts/mail";
import { pageTexts } from "@/lib/texts/page";
import { voiceOf } from "@/lib/texts/voice";

/** Was zu einer Buchung außerhalb der eigenen Datenbank gehört: Kalender, Videokonferenz, Mails und Webhooks. */

/** Was Mails, Webhooks und das Aufräumen über eine Buchung wissen müssen */
export const BOOKING_DETAILS = { eventType: true, organization: true, attendees: true, host: true } satisfies Prisma.BookingInclude;
export type BookingDetails = Prisma.BookingGetPayload<{ include: typeof BOOKING_DETAILS }>;

/** Alle Gastgeber einer Buchung, der Organisator zuerst */
export async function hostsOf(booking: BookingDetails, client: Prisma.TransactionClient = db) {
  const { host, coHostIds } = booking;
  const coHosts = coHostIds.length ? await client.user.findMany({ where: { id: { in: coHostIds } } }) : [];
  return [host, ...coHostIds.flatMap((id) => coHosts.find((u) => u.id === id) ?? [])];
}

/** Nur bei diesem Stand der Buchung stimmt der Inhalt der Mail noch */
const VALID_WHILE: Record<BookingEvent["type"], BookingStatus> = {
  requested: "PENDING",
  openRequest: "PENDING",
  declined: "DECLINED",
  created: "CONFIRMED",
  restored: "CONFIRMED",
  handedOver: "CONFIRMED",
  rescheduled: "CONFIRMED",
  reminder: "CONFIRMED",
  followUp: "CONFIRMED",
  cancelled: "CANCELLED",
};

/** Mails an alle Beteiligten */
export function mailJobs(booking: BookingDetails, hosts: BookingDetails["host"][], event: BookingEvent): NewJob[] {
  const onlyIf = { bookingId: booking.id, status: VALID_WHILE[event.type] };
  const expiresAt = event.type === "followUp" ? undefined : event.type === "reminder" ? booking.startTime : booking.endTime;
  return bookingMails({ ...booking, hosts }, event).map((mail) => ({ kind: "mail", payload: { ...mail, onlyIf }, expiresAt }));
}

/** Löscht, was zu einer Buchung in Kalender und Zoom steht. */
export function cleanupJobs(b: Pick<BookingDetails, "hostId" | "googleEventId" | "calendarProvider" | "calendarAccountId" | "calendarId" | "zoomMeetingId">): NewJob[] {
  const jobs: NewJob[] = [];
  if (b.googleEventId) {
    const place = { userId: b.hostId, eventId: b.googleEventId, provider: b.calendarProvider, accountId: b.calendarAccountId, calendarId: b.calendarId };
    jobs.push({ kind: "calendar", payload: place });
  }
  if (b.zoomMeetingId && !b.zoomMeetingId.startsWith("demo-")) jobs.push({ kind: "zoom", payload: { userId: b.hostId, meetingId: b.zoomMeetingId } });
  return jobs;
}

type Hook = Parameters<typeof webhookJobs>[2][number];
type Appointment = Pick<BookingDetails, "id" | "startTime">;

/** Verschoben: was bisher galt und was jetzt gilt */
export const rescheduledEvent = (from: Appointment, to: Appointment): Hook => ({
  event: "booking.rescheduled",
  data: { from: { id: from.id, start: from.startTime.toISOString() }, to: { id: to.id, start: to.startTime.toISOString() } },
});

/** Übergeben: der Termin mit seinem neuen Gastgeber und wer es vorher war */
export const reassignedEvent = (booking: BookingDetails, previousHostId: string): Hook => ({
  event: "booking.reassigned",
  data: { ...bookingPayload(booking), eventTypeSlug: booking.eventType.slug, previousHostId },
});

/** Webhook-Ereignisse einer neuen oder verschobenen Buchung */
function changeEvents(booking: BookingDetails, replaces?: BookingDetails): Hook[] {
  const created: Hook = { event: "booking.created", data: { ...bookingPayload(booking), eventTypeSlug: booking.eventType.slug } };
  if (!replaces) return [created];
  return [created, { event: "booking.cancelled", data: bookingPayload({ ...replaces, status: "CANCELLED" }) }, rescheduledEvent(replaces, booking)];
}

/** Round Robin: Fällt ein Termin weg, rückt die Person in der Reihenfolge wieder nach vorn. */
export async function giveBackTurn(tx: Prisma.TransactionClient, booking: BookingDetails) {
  if (booking.eventType.mode !== "ROUND_ROBIN") return;
  const where = { eventTypeId: booking.eventTypeId, userId: booking.hostId };
  const host = await tx.eventTypeHost.findFirst({ where, select: { weight: true, turn: true } });
  if (host) await tx.eventTypeHost.updateMany({ where, data: { turn: Math.max(0, host.turn - 1 / Math.max(1, host.weight)) } });
}

/** Round Robin: Wer einen Termin übernimmt, war damit an der Reihe. */
export async function takeTurn(tx: Prisma.TransactionClient, booking: BookingDetails) {
  if (booking.eventType.mode !== "ROUND_ROBIN") return;
  const hosts = await tx.eventTypeHost.findMany({ where: { eventTypeId: booking.eventTypeId }, select: { userId: true, weight: true, turn: true } });
  const [next] = rankRoundRobin(hosts.map((h) => ({ id: h.userId, weight: h.weight, turn: h.turn })), [booking.hostId]);
  if (next) await tx.eventTypeHost.updateMany({ where: { eventTypeId: booking.eventTypeId, userId: next.id }, data: { turn: next.nextTurn } });
}

/**
 * Schließt eine offene Anfrage und gibt ihre Zeit wieder frei. Liefert false, wenn sie inzwischen beantwortet
 * oder auf eine andere Zeit geändert wurde.
 */
export async function closeRequest(tx: Prisma.TransactionClient, request: BookingDetails, closed: { closedBy: ClosedBy; cancelReason?: string | null }) {
  const { count } = await tx.booking.updateMany({
    where: { id: request.id, status: "PENDING", startTime: request.startTime },
    data: { status: "DECLINED", cancelledAt: new Date(), ...closed },
  });
  if (!count) return false;
  // Sollte ein Termin bei derselben Person verschoben werden, kam niemand Neues an die Reihe
  const original = request.rescheduledFromId ? await tx.booking.findUnique({ where: { id: request.rescheduledFromId }, select: { hostId: true } }) : null;
  if (original?.hostId !== request.hostId) await giveBackTurn(tx, request);
  return true;
}

/** Fällt ein Termin weg, erledigen sich auch offene Anfragen, ihn zu verschieben. */
export async function closeMoveRequests(tx: Prisma.TransactionClient, booking: BookingDetails, closedBy: ClosedBy) {
  const open = await tx.booking.findMany({ where: { rescheduledFromId: booking.id, status: "PENDING" }, include: BOOKING_DETAILS });
  for (const request of open) await closeRequest(tx, request, { closedBy });
}

/** Zoom-Meeting, das es für einen Termin schon gibt */
type ZoomMeeting = { meetingId: string; joinUrl: string };

/**
 * Legt Videokonferenz (Zoom) und Kalender-Eintrag (Google oder Outlook) an und liefert, was davon an der Buchung
 * steht. Schlägt etwas fehl, bleibt nichts davon übrig.
 */
export async function enterInCalendar(booking: BookingDetails, zoom?: ZoomMeeting) {
  const { host: organizer, eventType: et, startTime: start, endTime: end } = booking;
  const [, ...coHosts] = await hostsOf(booking);
  const customer = booking.attendees.find((a) => !a.isGuest) ?? booking.attendees[0];
  const guests = booking.attendees.filter((a) => a !== customer);
  // Den Kalender-Eintrag sehen alle Eingeladenen
  const voice = voiceOf(booking.language, booking.organization.salutation);
  const answers = readAnswers(booking.intakeAnswers);
  const phoneQuestion = parseIntake(et.intake).questions.find((q) => q.kind === "phone");
  const phone = answers.find((a) => a.questionId === phoneQuestion?.id)?.answer;
  // Was der Kunde angegeben hat, steht mit im Kalender und bei Zoom
  const details = [booking.notes, answerLines(answers).join("\n")].filter(Boolean).join("\n\n") || undefined;
  let conference: ConferencePlan | undefined;
  try {
    conference = await planConference(et, organizer.id, {
      topic: `${et.title}: ${customer.name}`,
      start,
      durationMin: (end.getTime() - start.getTime()) / 60_000,
      timeZone: organizer.timeZone,
      agenda: details,
      phone: phone && `${pageTexts(voice).location.PHONE}: ${phone}`,
      seed: booking.id,
    }, zoom);
    const event = await createCalendarEvent(organizer.id, {
      summary: `${et.title}: ${customer.name}`,
      description: [
        conference.descriptionLine,
        et.customerNote,
        details,
        // Absagen soll nur können, wer gebucht hat
        guests.length ? null : `${mailTexts(voice).change}: ${appUrl()}/booking/${booking.manageToken}`,
      ]
        .filter(Boolean)
        .join("\n\n"),
      start,
      end,
      timeZone: organizer.timeZone,
      attendees: [
        { email: customer.email, displayName: customer.name },
        ...guests.map((g) => ({ email: g.email, displayName: g.name === g.email ? undefined : g.name })),
        ...coHosts.filter((u) => u.email).map((u) => ({ email: u.email!, displayName: u.name ?? undefined })),
      ],
      withMeet: conference.withMeet,
      location: conference.location,
      requestId: randomUUID(),
    });
    return {
      googleEventId: event.eventId,
      calendarProvider: event.provider as string,
      calendarAccountId: event.accountId,
      calendarId: event.calendarId,
      calendarUid: event.uid ?? null,
      calendarCheckedAt: new Date(),
      meetingUrl: conference.meetingUrl ?? event.meetUrl,
      zoomMeetingId: conference.zoomMeetingId ?? null,
    };
  } catch (err) {
    console.error("[booking] Termin konnte nicht eingetragen werden", err);
    if (conference?.zoomMeetingId && !zoom) await enqueueAndRun(booking.organizationId, cleanupJobs({ ...booking, googleEventId: null, zoomMeetingId: conference.zoomMeetingId }));
    throw new CustomerError((tx) => tx.calendarFailed, 502);
  }
}

type Completion = {
  /** Bisheriger Termin, an dessen Stelle dieser tritt */
  replaces?: BookingDetails;
  /** Wer die Anfrage bestätigt hat */
  approvedBy?: Partial<Actor>;
  /** Der Termin stand schon einmal fest, nur sein Eintrag im Kalender wurde gelöscht */
  again?: boolean;
  /** Nimmt die Buchung zurück, wenn sie nicht in den Kalender kommt */
  undo: () => Promise<unknown>;
};

/** Macht einen Termin fest: Er kommt in den Kalender, danach gehen Mails und Webhooks raus. Schlägt etwas fehl, wird alles zurückgenommen. */
export async function complete(booking: BookingDetails, { replaces, approvedBy, again, undo }: Completion): Promise<BookingDetails> {
  const zoom = again && booking.zoomMeetingId && booking.meetingUrl ? { meetingId: booking.zoomMeetingId, joinUrl: booking.meetingUrl } : undefined;
  const hosts = await hostsOf(booking);
  let entry: Awaited<ReturnType<typeof enterInCalendar>> | undefined;
  let jobIds: number[];
  let stillWanted = true;
  try {
    entry = await enterInCalendar(booking, zoom);
    const eventData = entry;
    Object.assign(booking, eventData);
    const mailEvent: BookingEvent = replaces ? { type: "rescheduled", previousStart: replaces.startTime, approvedBy } : again ? { type: "restored" } : { type: "created", approvedBy };
    const hooks = again ? [] : changeEvents(booking, replaces);
    jobIds = await db.$transaction(async (tx) => {
      const { count } = await tx.booking.updateMany({ where: { id: booking.id, status: "CONFIRMED" }, data: eventData });
      stillWanted = count > 0;
      if (replaces) await closeMoveRequests(tx, replaces, "HOST");
      return enqueue(tx, booking.organizationId, [
        ...(stillWanted ? [...mailJobs(booking, hosts, mailEvent), ...(await webhookJobs(tx, booking.organizationId, hooks))] : cleanupJobs(booking)),
        ...(replaces ? cleanupJobs(replaces) : []),
      ]);
    });
  } catch (err) {
    await undo();
    if (entry) await enqueueAndRun(booking.organizationId, cleanupJobs({ ...booking, zoomMeetingId: zoom ? null : entry.zoomMeetingId }));
    if (err instanceof CustomerError) throw err;
    console.error("[booking] Termin konnte nicht angelegt werden", err);
    throw new CustomerError((tx) => tx.calendarFailed, 502);
  }
  for (const id of [...hosts.map((h) => h.id), ...(replaces ? [replaces.hostId, ...replaces.coHostIds] : [])]) forgetBusy(id);
  await runSoon(jobIds);
  // Während der Eintrag entstand, hat jemand abgesagt. Aufgeräumt ist schon.
  if (!stillWanted) throw new CustomerError((tx) => tx.cancelledMeanwhile, 409);
  return booking;
}
