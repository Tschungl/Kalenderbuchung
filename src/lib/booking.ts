import { randomBytes } from "crypto";
import type { Language, Prisma } from "@prisma/client";
import { collides, isFull, rankRoundRobin } from "@/lib/availability";
import {
  BOOKING_DETAILS,
  cleanupJobs,
  closeMoveRequests,
  complete,
  giveBackTurn,
  hostsOf,
  mailJobs,
  type BookingDetails,
} from "@/lib/bookingEffects";
import type { Actor } from "@/lib/bookingMails";
import { forgetBusy } from "@/lib/busyCache";
import { db } from "@/lib/db";
import { changeDeadline } from "@/lib/deadline";
import { collectAnswers, intakeActive, parseIntake, phoneAnswer, readAnswers, storedAnswers, type AnswerInputs, type IntakeAnswer } from "@/lib/intake";
import { bookingPayload } from "@/lib/integrations/webhooks";
import { enqueue, runSoon, webhookJobs } from "@/lib/jobs";
import { formatDateTime } from "@/lib/mail";
import type { NegotiationRules } from "@/lib/negotiation/rules";
import { phoneKey } from "@/lib/phone";
import { declineRequest, originalOf } from "@/lib/requests";
import { atAnyTime, getSlotsForEventType, loadEventTypeOf, occupancy, type LoadedEventType, type MovedBooking } from "@/lib/slots";
import { CustomerError } from "@/lib/texts/errors";
import { chooseLanguage } from "@/lib/texts/voice";

export type BookingRequest = {
  start: Date;
  name: string;
  /** Fehlt nur, wenn das Team für jemanden ohne Adresse einträgt */
  email: string | null;
  phone?: string | null;
  timeZone: string;
  /** Weitere Teilnehmer, z.B. Kollegen des Buchenden: nur E-Mail oder mit Name */
  guests: (string | Guest)[];
  notes?: string;
  /** In dieser Sprache kommen die Mails. Ohne Angabe gilt die Einstellung am Meeting-Typ oder in der Organisation. */
  language?: Language;
  /** Einverstanden mit einer Nachricht nach dem Termin */
  followUpAllowed?: boolean;
};

export type Guest = { email: string; name?: string };

/** Vereinheitlicht die Gästeliste: kleingeschrieben, ohne Dubletten, ohne den Buchenden selbst. */
export function normalizeGuests(guests: (string | Guest)[], bookerEmail: string | null): Guest[] {
  const seen = new Set([bookerEmail?.trim().toLowerCase()]);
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

type CreateOptions = {
  rules?: NegotiationRules;
  /** Höheres Gäste-Limit, z.B. für Personen, nach denen der Gastgeber fragt */
  maxGuests?: number;
  /** Geprüfte Antworten auf die Fragen des Gastgebers */
  answers?: IntakeAnswer[];
  /** Der Gastgeber hat dieser Zeit schon zugestimmt */
  approved?: boolean;
  /** Nur diese Gastgeber kommen in Frage. Ohne Angabe alle des Meeting-Typs. */
  onlyHosts?: string[];
  /** Wer aus dem Team den Termin für den Kunden einträgt */
  enteredBy?: Actor;
  /** Wer aus dem Team ihn verschiebt */
  movedBy?: Actor;
};

export async function createBooking(et: LoadedEventType, req: BookingRequest, opts: CreateOptions = {}) {
  return book(et, req, opts);
}

/** Bucht mit den Antworten auf die Fragen des Gastgebers, so wie sie aus Formular und REST-API kommen. */
export async function createBookingWithAnswers(et: LoadedEventType, req: BookingRequest, input: AnswerInputs) {
  const intake = parseIntake(et.intake);
  if (!intakeActive(intake)) return book(et, req, {});
  const { answers, participants } = collectAnswers(intake, input);
  // Wer auf eine Frage hin genannt wird, zählt nicht zu den Gästen, die Kunden von sich aus mitbringen dürfen
  return book(et, { ...req, guests: [...req.guests, ...participants] }, { answers: storedAnswers(intake, answers, participants), maxGuests: et.maxGuests + participants.length });
}

/**
 * Bucht einen Termin; mit `replaces` ersetzt er eine bestehende Buchung. Verlangt der Meeting-Typ eine Bestätigung,
 * entsteht nur eine Anfrage: Die Zeit ist reserviert, in die Kalender kommt der Termin erst mit der Zusage
 * (siehe src/lib/requests.ts).
 */
async function book(et: LoadedEventType, req: BookingRequest, opts: CreateOptions & { replaces?: BookingDetails }) {
  const { replaces } = opts;
  // Eine offene Anfrage bleibt eine Anfrage, bis ein Gastgeber sie beantwortet
  const asRequest = replaces?.status === "PENDING" || (et.requiresConfirmation && !opts.approved);
  const guests = normalizeGuests(req.guests, req.email);
  const guestLimit = opts.maxGuests ?? et.maxGuests;
  // Beim Verschieben bleiben die bisherigen Gäste, auch wenn das Limit inzwischen kleiner ist
  if (!replaces && guests.length > guestLimit) throw new CustomerError((tx) => tx.tooManyGuests(guestLimit));
  const end = new Date(req.start.getTime() + et.durationMin * 60_000);

  // Slot serverseitig erneut prüfen (der Kalender kann sich seit dem Laden der Seite geändert haben)
  const { onlyHosts } = opts;
  const asked = onlyHosts ? { ...et, hosts: et.hosts.filter((h) => onlyHosts.includes(h.userId)) } : et;
  const slots = await getSlotsForEventType(asked, req.start, end, { rules: opts.rules, moved: replaces && movedBooking(replaces) });
  const slot = slots.find((s) => s.start.getTime() === req.start.getTime());
  if (!slot) {
    // Die angezeigten Zeiten waren veraltet: beim nächsten Laden frisch abfragen
    for (const h of et.hosts) forgetBusy(h.userId);
    throw new CustomerError((tx) => tx.taken, 409);
  }

  // Ist jemand in genau diesem Moment vergeben worden, kommt bei Round Robin die nächste Person dran
  for (const team of possibleTeams(et, slot.hostIds, replaces?.hostId)) {
    const phone = req.phone ?? phoneAnswer(et.intake, opts.answers);
    const reserved = await reserve(et, { ...req, phone, guests, end }, team, { ...opts, asRequest });
    if (!reserved) continue;
    const { booking, jobIds } = reserved;
    if (!asRequest) {
      return complete(booking, {
        replaces,
        by: opts.enteredBy ?? opts.movedBy,
        undo: () =>
          db.$transaction([
            db.booking.delete({ where: { id: booking.id } }),
            ...(replaces ? [db.booking.update({ where: { id: replaces.id }, data: { status: "CONFIRMED", cancelledAt: null } })] : []),
          ]),
      });
    }
    await runSoon(jobIds);
    return booking;
  }
  throw new CustomerError((tx) => tx.justTaken, 409);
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
type ReserveOptions = CreateOptions & { replaces?: BookingDetails; asRequest: boolean };

/** Trägt die Buchung ein, wenn die Zeit bei allen Gastgebern noch frei ist. Liefert sonst null. */
async function reserve(et: LoadedEventType, req: Request, { hostIds, nextTurn }: Team, { replaces, asRequest, answers, enteredBy }: ReserveOptions) {
  const [hostId, ...coHostIds] = hostIds;
  const time = { startTime: req.start, endTime: req.end, hostId, coHostIds };
  return db.$transaction(async (tx): Promise<{ booking: BookingDetails; jobIds: number[] } | null> => {
    // Gleichzeitige Buchungen laufen nacheinander: Sperre pro Gastgeber, mit Limit auch pro Meeting-Typ.
    // Die feste Reihenfolge verhindert, dass sich zwei Buchungen gegenseitig blockieren.
    const locks = [...(et.maxPerDay || et.maxPerWeek ? [et.id] : []), ...[...hostIds].sort()];
    for (const id of locks) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${id}, 0))`;
    const taken = await occupancy(et, hostIds, req.start, req.end, { ignoreId: replaces?.id, client: tx });
    const slot = { start: req.start, end: req.end, bufferBeforeMin: et.bufferBeforeMin, bufferAfterMin: et.bufferAfterMin };
    if ([...taken.values()].some(({ busy, full }) => collides(slot, busy) || isFull(req.start, full))) return null;

    if (replaces) await makeWay(tx, replaces, time, asRequest);
    if (nextTurn !== undefined) await tx.eventTypeHost.updateMany({ where: { eventTypeId: et.id, userId: hostId }, data: { turn: nextTurn } });

    const booking = replaces?.status === "PENDING"
      ? await tx.booking.findUniqueOrThrow({ where: { id: replaces.id }, include: BOOKING_DETAILS })
      : await tx.booking.create({
          data: {
            ...time,
            organizationId: et.organizationId,
            eventTypeId: et.id,
            notes: req.notes,
            language: req.language ?? chooseLanguage({ eventType: et, org: et.organization }),
            rescheduledFromId: replaces?.id,
            enteredById: enteredBy?.userId ?? replaces?.enteredById,
            intakeAnswers: answers,
            followUpAllowed: req.followUpAllowed,
            ...(asRequest ? { status: "PENDING", approvalToken: randomBytes(24).toString("base64url") } : {}),
            attendees: {
              create: [
                { name: req.name, email: req.email, phone: req.phone, phoneKey: req.phone ? phoneKey(req.phone) || null : null, timeZone: req.timeZone },
                ...req.guests.map((g) => ({ name: g.name ?? g.email, email: g.email, timeZone: req.timeZone, isGuest: true })),
              ],
            },
          },
          include: BOOKING_DETAILS,
        });
    if (!asRequest) return { booking, jobIds: [] };
    const current = await originalOf(booking, tx);
    const jobs = [
      ...mailJobs(booking, await hostsOf(booking, tx), { type: "requested", previousStart: current?.startTime }),
      ...(await webhookJobs(tx, et.organizationId, [{ event: "booking.requested", data: { ...bookingPayload(booking), eventTypeSlug: et.slug } }])),
    ];
    return { booking, jobIds: await enqueue(tx, et.organizationId, jobs) };
  });
}

/**
 * Löst ab, was bisher galt. Das gehört in dieselbe Transaktion wie der neue Eintrag: Wird zweimal gleichzeitig
 * verschoben, klappt es nur einmal.
 */
async function makeWay(tx: Prisma.TransactionClient, old: BookingDetails, time: { startTime: Date; endTime: Date; hostId: string; coHostIds: string[] }, asRequest: boolean) {
  if (old.status === "PENDING") {
    // Eine offene Anfrage bekommt nur eine andere Zeit, der Link des Kunden bleibt gültig. Die Frist beginnt von vorn.
    const { count } = await tx.booking.updateMany({ where: { id: old.id, status: "PENDING" }, data: { ...time, createdAt: new Date(), requestRemindedAt: null } });
    if (!count) throw new CustomerError((tx) => tx.requestChanged, 409);
  } else if (asRequest) {
    // Der feste Termin gilt weiter, bis ein Gastgeber der neuen Zeit zustimmt
    const open = await tx.booking.count({ where: { rescheduledFromId: old.id, status: "PENDING" } });
    if (open) throw new CustomerError((tx) => tx.requestPending, 409);
    return;
  } else {
    const { count } = await tx.booking.updateMany({ where: { id: old.id, status: "CONFIRMED" }, data: { status: "CANCELLED", cancelledAt: new Date() } });
    if (!count) throw new CustomerError((tx) => tx.bookingChanged, 409);
  }
  if (old.hostId !== time.hostId) await giveBackTurn(tx, old);
}

function checkDeadline(booking: BookingDetails) {
  const deadline = changeDeadline(booking);
  if (new Date() < deadline) return;
  const timeZone = booking.attendees.find((a) => !a.isGuest)?.timeZone ?? "Europe/Berlin";
  throw new CustomerError((tx) => tx.tooLate(formatDateTime(deadline, timeZone, tx.locale)), 403);
}

const findByToken = (manageToken: string) => db.booking.findUnique({ where: { manageToken }, include: BOOKING_DETAILS });
const isOver = (booking: BookingDetails) => booking.status === "CANCELLED" || booking.status === "DECLINED";

/** Sagt einen Termin ab oder zieht eine Anfrage zurück. `by` = wer aus dem Team es war; fehlt es, war es der Kunde. */
export async function cancelBooking(manageToken: string, { by, reason }: { by?: Actor; reason?: string } = {}) {
  const booking = await findByToken(manageToken);
  if (!booking) throw new CustomerError((tx) => tx.bookingNotFound, 404);
  if (isOver(booking)) return booking;
  const closedBy = by ? ("HOST" as const) : ("CUSTOMER" as const);
  if (booking.status === "PENDING") return declineRequest(booking, { closedBy, by, reason });
  if (booking.startTime <= new Date()) throw new CustomerError((tx) => tx.bookingStarted);
  if (!by) checkDeadline(booking);
  const cancelReason = reason?.trim() || null;
  const change = { status: "CANCELLED" as const, cancelledAt: new Date(), cancelReason, closedBy };
  const cancelled = { ...booking, ...change };
  const hosts = await hostsOf(booking);

  const jobIds = await db.$transaction(async (tx) => {
    // Nur eine Absage zählt, auch wenn Kunde und Gastgeber gleichzeitig absagen
    const { count } = await tx.booking.updateMany({ where: { id: booking.id, status: "CONFIRMED" }, data: change });
    if (!count) return [];
    await giveBackTurn(tx, booking);
    await closeMoveRequests(tx, booking, closedBy);
    return enqueue(tx, booking.organizationId, [
      ...cleanupJobs(booking),
      ...mailJobs(cancelled, hosts, { type: "cancelled", by, reason: cancelReason ?? undefined }),
      ...(await webhookJobs(tx, booking.organizationId, [{ event: "booking.cancelled", data: bookingPayload(cancelled) }])),
    ]);
  });
  for (const { id } of hosts) forgetBusy(id);
  await runSoon(jobIds);
  return cancelled;
}

type Moved = Pick<BookingDetails, "id" | "status" | "hostId" | "coHostIds" | "startTime" | "endTime" | "googleEventId" | "calendarUid">;

/** Eine Buchung als „wird gerade verschoben“: ihre Zeit zählt bei allen Beteiligten als frei. */
export function movedBooking(b: Moved): MovedBooking {
  // Eine Anfrage steht noch in keinem Kalender. Was dort zur selben Zeit steht, ist etwas anderes.
  const hostIds = b.status === "PENDING" ? [] : [b.hostId, ...b.coHostIds];
  return { id: b.id, hostIds, start: b.startTime, end: b.endTime, eventId: b.googleEventId, uid: b.calendarUid };
}

type MoveOptions = {
  /** Wer aus dem Team es ist. Fehlt bei Kunden und über die REST-API. */
  by?: Actor;
  /** Das eigene Team braucht keine Bestätigung und keine Frist */
  byTeam?: boolean;
  /** Auch zu Zeiten, die Kunden nicht angeboten bekommen */
  anyTime?: boolean;
};

/**
 * Verschiebt eine Buchung: Die neue ersetzt die alte in einem Schritt, mit allen Prüfungen.
 * Klappt das nicht, bleibt die alte bestehen.
 */
export async function rescheduleBooking(manageToken: string, newStart: Date, { by, byTeam = !!by, anyTime = false }: MoveOptions = {}) {
  const old = await findByToken(manageToken);
  if (!old) throw new CustomerError((tx) => tx.bookingNotFound, 404);
  if (isOver(old)) throw new CustomerError((tx) => tx.bookingCancelled, 409);
  if (old.startTime < new Date()) throw new CustomerError((tx) => tx.bookingOver);
  if (old.startTime.getTime() === newStart.getTime()) throw new CustomerError((tx) => tx.sameTime);
  if (!byTeam && old.status === "CONFIRMED") checkDeadline(old);
  const et = await loadEventTypeOf(old, { forTeam: anyTime });
  if (!et) throw new CustomerError((tx) => tx.eventTypeGone, 404);
  const main = old.attendees.find((a) => !a.isGuest) ?? old.attendees[0];
  if (!main) throw new CustomerError((tx) => tx.bookingNotFound, 404);
  return book(
    anyTime ? atAnyTime(et) : et,
    {
      start: newStart,
      name: main.name,
      email: main.email,
      phone: main.phone,
      timeZone: main.timeZone,
      guests: old.attendees.flatMap((a) => (a.isGuest && a.email ? { email: a.email, name: a.name !== a.email ? a.name : undefined } : [])),
      notes: old.notes ?? undefined,
      language: old.language,
      followUpAllowed: old.followUpAllowed,
    },
    { replaces: old, approved: byTeam, movedBy: by, answers: old.intakeAnswers ? readAnswers(old.intakeAnswers) : undefined },
  );
}
