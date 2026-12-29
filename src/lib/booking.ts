import { randomUUID } from "crypto";
import type { Prisma } from "@prisma/client";
import { appUrl } from "@/lib/appUrl";
import { collides, isFull, rankRoundRobin } from "@/lib/availability";
import { bookingMails, type BookingEvent } from "@/lib/bookingMails";
import { forgetBusy } from "@/lib/busyCache";
import { createCalendarEvent } from "@/lib/calendar";
import { planConference, type ConferencePlan } from "@/lib/conference";
import { db } from "@/lib/db";
import { changeDeadline } from "@/lib/deadline";
import { UserError } from "@/lib/formAction";
import { answerLines, collectAnswers, intakeActive, parseIntake, readAnswers, storedAnswers, type AnswerInputs, type IntakeAnswer } from "@/lib/intake";
import { bookingPayload } from "@/lib/integrations/webhooks";
import { enqueue, enqueueAndRun, runSoon, webhookJobs, type NewJob } from "@/lib/jobs";
import { formatDateTime } from "@/lib/mail";
import type { NegotiationRules } from "@/lib/negotiation/rules";
import { getSlotsForEventType, loadEventTypeById, occupancy, type LoadedEventType, type MovedBooking } from "@/lib/slots";

export class BookingError extends UserError {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export type BookingRequest = {
  start: Date;
  name: string;
  email: string;
  timeZone: string;
  /** Weitere Teilnehmer, z.B. Kollegen des Buchenden: nur E-Mail oder mit Name */
  guests: (string | Guest)[];
  notes?: string;
};

export type Guest = { email: string; name?: string };

/** Vereinheitlicht die Gästeliste: kleingeschrieben, ohne Dubletten, ohne den Buchenden selbst. */
export function normalizeGuests(guests: (string | Guest)[], bookerEmail: string): Guest[] {
  const seen = new Set([bookerEmail.trim().toLowerCase()]);
  const out: Guest[] = [];
  for (const g of guests) {
    const email = (typeof g === "string" ? g : g.email).trim().toLowerCase();
    const name = typeof g === "string" ? undefined : g.name?.trim() || undefined;
    if (!email || seen.has(email)) continue;
    seen.add(email);
    out.push({ email, name });
  }
  return out;
}

/** Was Mails, Webhooks und das Aufräumen über eine Buchung wissen müssen */
export const BOOKING_DETAILS = { eventType: true, organization: true, attendees: true, host: true } satisfies Prisma.BookingInclude;
type BookingDetails = Prisma.BookingGetPayload<{ include: typeof BOOKING_DETAILS }>;

type CreateOptions = {
  rules?: NegotiationRules;
  /** Höheres Gäste-Limit, z.B. für Personen, nach denen der Gastgeber fragt */
  maxGuests?: number;
  /** Geprüfte Antworten auf die Fragen des Gastgebers */
  answers?: IntakeAnswer[];
};

export async function createBooking(et: LoadedEventType, req: BookingRequest, opts: CreateOptions = {}) {
  return book(et, req, opts);
}

/** Bucht mit den Antworten auf die Fragen des Gastgebers, so wie sie aus Formular und REST-API kommen. */
export async function createBookingWithAnswers(et: LoadedEventType, req: BookingRequest, input: AnswerInputs) {
  const intake = parseIntake(et.intake);
  if (!intakeActive(intake)) return book(et, req, {});
  const asked = collectAnswers(intake, input);
  if ("error" in asked) throw new BookingError(asked.error);
  const { answers, participants } = asked;
  // Wer auf eine Frage hin genannt wird, zählt nicht zu den Gästen, die Kunden von sich aus mitbringen dürfen
  return book(et, { ...req, guests: [...req.guests, ...participants] }, { answers: storedAnswers(intake, answers, participants), maxGuests: et.maxGuests + participants.length });
}

/** Bucht einen Termin; mit `replaces` ersetzt er eine bestehende Buchung. */
async function book(et: LoadedEventType, req: BookingRequest, opts: CreateOptions & { replaces?: BookingDetails }) {
  const { replaces } = opts;
  const guests = normalizeGuests(req.guests, req.email);
  const guestLimit = opts.maxGuests ?? et.maxGuests;
  // Beim Verschieben bleiben die bisherigen Gäste, auch wenn das Limit inzwischen kleiner ist
  if (!replaces && guests.length > guestLimit) throw new BookingError(`Maximal ${guestLimit} weitere Gäste erlaubt.`);
  const end = new Date(req.start.getTime() + et.durationMin * 60_000);

  // Slot serverseitig erneut prüfen (der Kalender kann sich seit dem Laden der Seite geändert haben)
  const slots = await getSlotsForEventType(et, req.start, end, { rules: opts.rules, moved: replaces && movedBooking(replaces) });
  const slot = slots.find((s) => s.start.getTime() === req.start.getTime());
  if (!slot) {
    // Die angezeigten Zeiten waren veraltet: beim nächsten Laden frisch abfragen
    for (const h of et.hosts) forgetBusy(h.userId);
    throw new BookingError("Dieser Termin ist leider nicht mehr frei.", 409);
  }

  // Ist jemand in genau diesem Moment vergeben worden, kommt bei Round Robin die nächste Person dran
  for (const team of possibleTeams(et, slot.hostIds, replaces?.hostId)) {
    const booking = await reserve(et, { ...req, guests, end }, team, opts);
    if (booking) return complete(et, { ...req, guests, end }, booking, replaces);
  }
  throw new BookingError("Dieser Termin wurde gerade vergeben.", 409);
}

/** Wer den Termin übernimmt: zuerst der Organisator, dann weitere Gastgeber */
type Team = { hostIds: string[]; nextTurn?: number };

function possibleTeams(et: LoadedEventType, freeIds: string[], currentHostId?: string): Team[] {
  if (et.mode !== "ROUND_ROBIN") return [{ hostIds: freeIds }];
  const ranked = rankRoundRobin(et.hosts.map((h) => ({ id: h.userId, weight: h.weight, turn: h.turn })), freeIds);
  const teams = ranked.map((r): Team => (r.id === currentHostId ? { hostIds: [r.id] } : { hostIds: [r.id], nextTurn: r.nextTurn }));
  // Beim Verschieben bleibt es möglichst bei derselben Person
  return teams.sort((a, b) => Number(b.hostIds[0] === currentHostId) - Number(a.hostIds[0] === currentHostId));
}

type Request = Omit<BookingRequest, "guests"> & { guests: Guest[]; end: Date };

/** Trägt die Buchung ein, wenn die Zeit bei allen Gastgebern noch frei ist. Liefert sonst null. */
async function reserve(et: LoadedEventType, req: Request, { hostIds, nextTurn }: Team, opts: CreateOptions & { replaces?: BookingDetails }) {
  const { replaces } = opts;
  const [hostId, ...coHostIds] = hostIds;
  return db.$transaction(async (tx) => {
    // Gleichzeitige Buchungen laufen nacheinander: Sperre pro Gastgeber, mit Limit auch pro Meeting-Typ.
    // Die feste Reihenfolge verhindert, dass sich zwei Buchungen gegenseitig blockieren.
    const locks = [...(et.maxPerDay || et.maxPerWeek ? [et.id] : []), ...[...hostIds].sort()];
    for (const id of locks) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${id}, 0))`;
    const taken = await occupancy(et, hostIds, req.start, req.end, { ignoreId: replaces?.id, client: tx });
    const slot = { start: req.start, end: req.end, bufferBeforeMin: et.bufferBeforeMin, bufferAfterMin: et.bufferAfterMin };
    if ([...taken.values()].some(({ busy, full }) => collides(slot, busy) || isFull(req.start, full))) return null;

    if (replaces) {
      // Alt und neu wechseln in einem Schritt, auch wenn zweimal gleichzeitig verschoben wird
      const { count } = await tx.booking.updateMany({ where: { id: replaces.id, status: "CONFIRMED" }, data: { status: "CANCELLED", cancelledAt: new Date() } });
      if (!count) throw new BookingError("Dieser Termin wurde inzwischen abgesagt oder verschoben.", 409);
      if (replaces.hostId !== hostId) await giveBackTurn(tx, replaces);
    }
    if (nextTurn !== undefined) await tx.eventTypeHost.updateMany({ where: { eventTypeId: et.id, userId: hostId }, data: { turn: nextTurn } });
    return tx.booking.create({
      data: {
        organizationId: et.organizationId,
        eventTypeId: et.id,
        hostId,
        coHostIds,
        startTime: req.start,
        endTime: req.end,
        notes: req.notes,
        rescheduledFromId: replaces?.id,
        intakeAnswers: opts.answers,
        attendees: {
          create: [
            { name: req.name, email: req.email, timeZone: req.timeZone },
            ...req.guests.map((g) => ({ name: g.name ?? g.email, email: g.email, timeZone: req.timeZone, isGuest: true })),
          ],
        },
      },
      include: BOOKING_DETAILS,
    });
  });
}

/**
 * Videokonferenz (Zoom) und Kalender-Eintrag (Google oder Outlook) anlegen, danach Mails und Webhooks.
 * Schlägt etwas fehl, wird alles zurückgenommen und eine ersetzte Buchung gilt wieder.
 */
async function complete(et: LoadedEventType, req: Request, booking: BookingDetails, replaces?: BookingDetails) {
  const organizer = booking.host;
  const coHosts = booking.coHostIds.map((id) => et.hosts.find((h) => h.userId === id)!.user);
  const hostIds = [organizer.id, ...booking.coHostIds];
  const answers = readAnswers(booking.intakeAnswers);
  const phoneQuestion = parseIntake(et.intake).questions.find((q) => q.kind === "phone");
  // Was der Kunde angegeben hat, steht mit im Kalender und bei Zoom
  const details = [req.notes, answerLines(answers).join("\n")].filter(Boolean).join("\n\n") || undefined;
  let conference: ConferencePlan | null = null;
  let event: Awaited<ReturnType<typeof createCalendarEvent>> | null = null;
  try {
    conference = await planConference(et, organizer.id, {
      topic: `${et.title}: ${req.name}`,
      start: req.start,
      durationMin: et.durationMin,
      timeZone: organizer.timeZone,
      agenda: details,
      phone: answers.find((a) => a.questionId === phoneQuestion?.id)?.answer,
      seed: booking.id,
    });
    event = await createCalendarEvent(organizer.id, {
      summary: `${et.title}: ${req.name}`,
      description: [
        conference.descriptionLine,
        details,
        // Die Beschreibung sehen alle Eingeladenen. Absagen soll nur können, wer gebucht hat.
        req.guests.length ? null : `Verschieben oder absagen: ${appUrl()}/booking/${booking.manageToken}`,
      ]
        .filter(Boolean)
        .join("\n\n"),
      start: req.start,
      end: req.end,
      timeZone: organizer.timeZone,
      attendees: [
        { email: req.email, displayName: req.name },
        ...req.guests.map((g) => ({ email: g.email, displayName: g.name })),
        ...coHosts.filter((u) => u.email).map((u) => ({ email: u.email!, displayName: u.name ?? undefined })),
      ],
      withMeet: conference.withMeet,
      location: conference.location,
      requestId: randomUUID(),
    });
    const eventData = {
      googleEventId: event.eventId,
      calendarProvider: event.provider,
      calendarAccountId: event.accountId,
      calendarId: event.calendarId,
      calendarUid: event.uid ?? null,
      meetingUrl: conference.meetingUrl ?? event.meetUrl,
      zoomMeetingId: conference.zoomMeetingId ?? null,
    };
    Object.assign(booking, eventData);
    const mailEvent: BookingEvent = replaces ? { type: "rescheduled", previousStart: replaces.startTime } : { type: "created" };
    const jobIds = await db.$transaction(async (tx) => {
      await tx.booking.update({ where: { id: booking.id }, data: eventData });
      return enqueue(tx, et.organizationId, [
        ...mailJobs(booking, coHosts, mailEvent),
        ...(await webhookJobs(tx, et.organizationId, changeEvents(booking, replaces))),
        ...(replaces ? cleanupJobs(replaces) : []),
      ]);
    });
    for (const id of [...hostIds, ...(replaces ? [replaces.hostId, ...replaces.coHostIds] : [])]) forgetBusy(id);
    await runSoon(jobIds);
    return booking;
  } catch (err) {
    console.error("[booking] Termin konnte nicht angelegt werden", err);
    await db.$transaction([
      db.booking.delete({ where: { id: booking.id } }),
      ...(replaces ? [db.booking.update({ where: { id: replaces.id }, data: { status: "CONFIRMED", cancelledAt: null } })] : []),
    ]);
    await enqueueAndRun(
      et.organizationId,
      cleanupJobs({
        hostId: organizer.id,
        googleEventId: event?.eventId ?? null,
        calendarProvider: event?.provider ?? "",
        calendarAccountId: event?.accountId ?? null,
        calendarId: event?.calendarId ?? "",
        zoomMeetingId: conference?.zoomMeetingId ?? null,
      }),
    );
    throw new BookingError("Der Termin konnte nicht im Kalender eingetragen werden. Bitte später erneut versuchen.", 502);
  }
}

/** Mails an alle Beteiligten. Solange sie nicht verschickt sind, gelten sie nur für den jetzigen Stand der Buchung. */
function mailJobs(booking: BookingDetails, coHosts: BookingDetails["host"][], event: BookingEvent): NewJob[] {
  const onlyIf = { bookingId: booking.id, status: event.type === "cancelled" ? ("CANCELLED" as const) : ("CONFIRMED" as const) };
  return bookingMails({ ...booking, hosts: [booking.host, ...coHosts] }, event).map((mail) => ({
    kind: "mail",
    payload: { ...mail, onlyIf },
    expiresAt: booking.endTime,
  }));
}

/** Löscht, was zu einer Buchung in Kalender und Zoom steht. */
function cleanupJobs(b: Pick<BookingDetails, "hostId" | "googleEventId" | "calendarProvider" | "calendarAccountId" | "calendarId" | "zoomMeetingId">): NewJob[] {
  const jobs: NewJob[] = [];
  if (b.googleEventId) {
    const place = { userId: b.hostId, eventId: b.googleEventId, provider: b.calendarProvider, accountId: b.calendarAccountId, calendarId: b.calendarId };
    jobs.push({ kind: "calendar", payload: place });
  }
  if (b.zoomMeetingId && !b.zoomMeetingId.startsWith("demo-")) jobs.push({ kind: "zoom", payload: { userId: b.hostId, meetingId: b.zoomMeetingId } });
  return jobs;
}

/** Webhook-Ereignisse einer neuen oder verschobenen Buchung */
function changeEvents(booking: BookingDetails, replaces?: BookingDetails): Parameters<typeof webhookJobs>[2] {
  const created = { event: "booking.created" as const, data: { ...bookingPayload(booking), eventTypeSlug: booking.eventType.slug } };
  if (!replaces) return [created];
  return [
    created,
    { event: "booking.cancelled", data: bookingPayload({ ...replaces, status: "CANCELLED" }) },
    {
      event: "booking.rescheduled",
      data: {
        from: { id: replaces.id, start: replaces.startTime.toISOString() },
        to: { id: booking.id, start: booking.startTime.toISOString() },
      },
    },
  ];
}

/** Round Robin: Fällt ein Termin weg, rückt die Person in der Reihenfolge wieder nach vorn. */
async function giveBackTurn(tx: Prisma.TransactionClient, booking: BookingDetails) {
  if (booking.eventType.mode !== "ROUND_ROBIN") return;
  const where = { eventTypeId: booking.eventTypeId, userId: booking.hostId };
  const host = await tx.eventTypeHost.findFirst({ where, select: { weight: true, turn: true } });
  if (host) await tx.eventTypeHost.updateMany({ where, data: { turn: Math.max(0, host.turn - 1 / Math.max(1, host.weight)) } });
}

function checkDeadline(booking: BookingDetails) {
  const deadline = changeDeadline(booking);
  if (new Date() < deadline) return;
  const timeZone = booking.attendees.find((a) => !a.isGuest)?.timeZone ?? "Europe/Berlin";
  throw new BookingError(`Das war nur bis ${formatDateTime(deadline, timeZone)} möglich. Bitte direkt beim Gastgeber melden.`, 403);
}

const findByToken = (manageToken: string) => db.booking.findUnique({ where: { manageToken }, include: BOOKING_DETAILS });

/** `by` = wer aus dem Team abgesagt hat; fehlt es, war es der Kunde. */
export async function cancelBooking(manageToken: string, { by, reason }: { by?: { userId?: string; name: string }; reason?: string } = {}) {
  const booking = await findByToken(manageToken);
  if (!booking) throw new BookingError("Buchung nicht gefunden.", 404);
  if (booking.status === "CANCELLED") return booking;
  if (booking.startTime <= new Date()) throw new BookingError("Dieser Termin hat schon begonnen und kann nicht mehr abgesagt werden.");
  if (!by) checkDeadline(booking);
  const cancelReason = reason?.trim() || null;
  const cancelled = { ...booking, status: "CANCELLED" as const, cancelledAt: new Date(), cancelReason };
  const coHosts = booking.coHostIds.length ? await db.user.findMany({ where: { id: { in: booking.coHostIds } } }) : [];

  const jobIds = await db.$transaction(async (tx) => {
    // Nur eine Absage zählt, auch wenn Kunde und Gastgeber gleichzeitig absagen
    const { count } = await tx.booking.updateMany({
      where: { id: booking.id, status: "CONFIRMED" },
      data: { status: "CANCELLED", cancelledAt: cancelled.cancelledAt, cancelReason },
    });
    if (!count) return [];
    await giveBackTurn(tx, booking);
    return enqueue(tx, booking.organizationId, [
      ...cleanupJobs(booking),
      ...mailJobs(cancelled, coHosts, { type: "cancelled", by, reason: cancelReason ?? undefined }),
      ...(await webhookJobs(tx, booking.organizationId, [{ event: "booking.cancelled", data: bookingPayload(cancelled) }])),
    ]);
  });
  for (const id of [booking.hostId, ...booking.coHostIds]) forgetBusy(id);
  await runSoon(jobIds);
  return cancelled;
}

/** Eine Buchung als „wird gerade verschoben“: ihre Zeit zählt bei allen Beteiligten als frei. */
export function movedBooking(b: Pick<BookingDetails, "id" | "hostId" | "coHostIds" | "startTime" | "endTime" | "googleEventId" | "calendarUid">): MovedBooking {
  return { id: b.id, hostIds: [b.hostId, ...b.coHostIds], start: b.startTime, end: b.endTime, eventId: b.googleEventId, uid: b.calendarUid };
}

/**
 * Verschiebt eine Buchung: Die neue ersetzt die alte in einem Schritt, mit allen Prüfungen.
 * Klappt das nicht, bleibt die alte bestehen. `byTeam`: Für das eigene Team gilt die Frist nicht.
 */
export async function rescheduleBooking(manageToken: string, newStart: Date, { byTeam = false } = {}) {
  const old = await findByToken(manageToken);
  if (!old) throw new BookingError("Buchung nicht gefunden.", 404);
  if (old.status === "CANCELLED") throw new BookingError("Dieser Termin wurde bereits abgesagt.", 409);
  if (old.startTime < new Date()) throw new BookingError("Vergangene Termine können nicht verschoben werden.", 400);
  if (old.startTime.getTime() === newStart.getTime()) throw new BookingError("Das ist dieselbe Zeit.", 400);
  if (!byTeam) checkDeadline(old);
  const et = await loadEventTypeById(old.eventTypeId);
  if (!et) throw new BookingError("Dieser Meeting-Typ ist nicht mehr buchbar.", 404);
  const main = old.attendees.find((a) => !a.isGuest) ?? old.attendees[0];
  if (!main) throw new BookingError("Buchung ohne Teilnehmer.", 400);
  return book(
    et,
    {
      start: newStart,
      name: main.name,
      email: main.email,
      timeZone: main.timeZone,
      guests: old.attendees.filter((a) => a.isGuest).map((a) => ({ email: a.email, name: a.name !== a.email ? a.name : undefined })),
      notes: old.notes ?? undefined,
    },
    { replaces: old, answers: old.intakeAnswers ? readAnswers(old.intakeAnswers) : undefined },
  );
}
