import { randomBytes } from "crypto";
import type { Language, Prisma } from "@prisma/client";
import { at, noteBooking } from "@/lib/activity";
import { collides, isFull, rankRoundRobin } from "@/lib/availability";
import {
  BOOKING_DETAILS,
  begin,
  closeMoveRequests,
  complete,
  hostsOf,
  leaveJobs,
  leaveTurn,
  mailJobs,
  settle,
  unchanged,
  type BookingDetails,
  type Started,
} from "@/lib/bookingEffects";
import type { Actor } from "@/lib/bookingMails";
import { forgetBusy } from "@/lib/busyCache";
import { checkOpenLimit, customerKey } from "@/lib/customerLimit";
import { db } from "@/lib/db";
import { changeDeadline } from "@/lib/deadline";
import { SHARED, calendarBusyUntil, newGroupId, othersIn, sessionsBetween, takenIn } from "@/lib/group";
import { collectAnswers, intakeActive, parseIntake, phoneAnswer, readAnswers, storedAnswers, type AnswerInputs, type IntakeAnswer } from "@/lib/intake";
import { bookingPayload } from "@/lib/integrations/webhooks";
import { enqueue, runSoon, webhookJobs } from "@/lib/jobs";
import { lock } from "@/lib/lock";
import { formatDateTime } from "@/lib/mail";
import type { NegotiationRules } from "@/lib/negotiation/rules";
import { inTurn } from "@/lib/parallel";
import { phoneKey } from "@/lib/phone";
import { declineRequest, originalOf } from "@/lib/requests";
import { isGroup, seatsLeft } from "@/lib/seats";
import { atAnyTime, getSlotsForEventType, joinWindow, loadEventTypeOf, mayRunTwice, occupancy, onlyAt, type LoadedEventType, type MovedBooking } from "@/lib/slots";
import { CustomerError } from "@/lib/texts/errors";
import { both } from "@/lib/texts/team";
import { chooseLanguage } from "@/lib/texts/voice";
import { translator } from "@/lib/translation";
import { finishNow } from "@/lib/unfinished";
import { wishAfterMove, type Wish } from "@/lib/wish";

export type BookingRequest = {
  start: Date;
  name: string;
  /** Fehlt nur, wenn das Team für jemanden ohne Adresse einträgt */
  email: string | null;
  /** Firma des Kunden, freiwillig */
  company?: string | null;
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

type CreateOptions = Pick<Wish, "hostWished"> & {
  rules?: NegotiationRules;
  /** Höheres Gäste-Limit, z.B. für Personen, nach denen der Gastgeber fragt */
  maxGuests?: number;
  /** Geprüfte Antworten auf die Fragen des Gastgebers */
  answers?: IntakeAnswer[];
  /** Der Gastgeber muss zustimmen, auch wenn der Meeting-Typ das sonst nicht verlangt */
  asksFirst?: boolean;
  /** Der Gastgeber hat dieser Zeit schon zugestimmt */
  approved?: boolean;
  /** Nur diese Gastgeber kommen in Frage. Ohne Angabe alle des Meeting-Typs. */
  onlyHosts?: string[];
  /** Der Kunde bucht selbst: Dann gilt die Obergrenze für offene Termine */
  byCustomer?: boolean;
  /** Wer aus dem Team den Termin für den Kunden einträgt */
  enteredBy?: Actor;
  /** Wer aus dem Team ihn verschiebt */
  movedBy?: Actor;
  /** Serie, mit der er entsteht. Mails dazu gehen erst raus, wenn alle Termine feststehen (siehe src/lib/series.ts). */
  seriesId?: string;
  /** Fingerabdruck der Anfrage, siehe src/lib/bookOnce.ts */
  requestKey?: string;
};

export async function createBooking(et: LoadedEventType, req: BookingRequest, opts: CreateOptions = {}) {
  return book(et, req, opts);
}

/** Bucht mit den Antworten auf die Fragen des Gastgebers, so wie sie aus Formular und REST-API kommen. */
export async function createBookingWithAnswers(et: LoadedEventType, req: BookingRequest, input: AnswerInputs, opts: Wish & Pick<CreateOptions, "requestKey" | "byCustomer"> = {}) {
  const intake = parseIntake(et.intake);
  if (!intakeActive(intake)) return book(et, req, opts);
  const { answers, participants } = collectAnswers(intake, input, translator(et, req.language ?? "DE"));
  // Wer auf eine Frage hin genannt wird, zählt nicht zu den Gästen, die Kunden von sich aus mitbringen dürfen
  return book(et, { ...req, guests: [...req.guests, ...participants] }, { ...opts, answers: storedAnswers(intake, answers, participants), maxGuests: et.maxGuests + participants.length });
}

/**
 * Bucht einen Termin; mit `replaces` ersetzt er eine bestehende Buchung. Verlangt der Meeting-Typ eine Bestätigung,
 * entsteht nur eine Anfrage: Die Zeit ist reserviert, in die Kalender kommt der Termin erst mit der Zusage
 * (siehe src/lib/requests.ts). Bei Gruppen kommt der Kunde möglichst zu einem Termin dazu, den es schon gibt.
 */
async function book(et: LoadedEventType, req: BookingRequest, opts: CreateOptions & { replaces?: BookingDetails }) {
  const { replaces } = opts;
  // Eine offene Anfrage bleibt eine Anfrage, bis ein Gastgeber sie beantwortet
  const asRequest = replaces?.status === "PENDING" || ((et.requiresConfirmation || !!opts.asksFirst) && !opts.approved);
  const guests = normalizeGuests(req.guests, req.email);
  const guestLimit = opts.maxGuests ?? et.maxGuests;
  // Beim Verschieben bleiben die bisherigen Gäste, auch wenn das Limit inzwischen kleiner ist
  if (!replaces && guests.length > guestLimit) throw new CustomerError((tx) => tx.tooManyGuests(guestLimit));
  // Schon hier, damit niemand erst auf den Kalender wartet. Verbindlich gezählt wird beim Eintragen.
  const limited = limitedCustomer(et, req, opts);
  if (limited) await checkOpenLimit(db, et, limited);
  const end = new Date(req.start.getTime() + et.durationMin * 60_000);
  const request: Request = { ...req, phone: req.phone ?? phoneAnswer(et.intake, opts.answers), guests, end };
  const group = isGroup(et) && !asRequest;
  const joined = group && (await join(et, request, opts));
  if (joined && joined !== "full") return joined;

  // Slot serverseitig erneut prüfen (der Kalender kann sich seit dem Laden der Seite geändert haben)
  const { onlyHosts } = opts;
  const asked = onlyAt(et, onlyHosts);
  const tooMany = group && (1 + guests.length > et.seats || (joined === "full" && !mayRunTwice(et)));
  const slots = tooMany ? [] : await getSlotsForEventType(asked, req.start, end, { rules: opts.rules, moved: replaces && (await movedBooking(replaces)) });
  const slot = slots.find((s) => s.start.getTime() === req.start.getTime());
  if (!slot) {
    // Bei einem Ansturm steht im Kalender vielleicht schon die Gruppe, die gerade jemand anderes eröffnet hat
    const late = group && (await join(et, request, opts));
    if (late && late !== "full") return late;
    // Die angezeigten Zeiten waren veraltet: beim nächsten Laden frisch abfragen
    for (const h of et.hosts) forgetBusy(h.userId);
    throw new CustomerError((tx) => (guests.length && (tooMany || joined === "full") ? tx.notEnoughSeats : tx.taken), 409);
  }

  // Ist jemand in genau diesem Moment vergeben worden, kommt bei Round Robin die nächste Person dran
  for (const team of possibleTeams(et, slot.hostIds, replaces?.hostId)) {
    const reserved = await reserve(et, request, team, { ...opts, asRequest, group });
    if (!reserved) {
      // Vielleicht hat gerade jemand anderes die Gruppe eröffnet
      const late = group && (await join(et, request, opts));
      if (late && late !== "full") return late;
      continue;
    }
    const { booking, started, jobIds = [] } = reserved;
    if (started) return complete(booking, started, { replaces });
    await runSoon(jobIds);
    return booking;
  }
  throw new CustomerError((tx) => tx.justTaken, 409);
}

/** Adresse des Kunden, wenn für ihn die Obergrenze gilt */
const limitedCustomer = (et: LoadedEventType, { email }: Pick<BookingRequest, "email">, { byCustomer }: CreateOptions) => (byCustomer && et.organization.maxOpenPerCustomer ? email : null);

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
type ReserveOptions = CreateOptions & { replaces?: BookingDetails; asRequest: boolean; /** Eröffnet einen Gruppentermin */ group: boolean };

/** Was an einer neuen Buchung vom Kunden kommt, unabhängig von Zeit und Gastgeber */
const contents = (et: LoadedEventType, req: Request, { replaces, answers, enteredBy, seriesId, requestKey }: Pick<ReserveOptions, "replaces" | "answers" | "enteredBy" | "seriesId" | "requestKey">) =>
  ({
    organizationId: et.organizationId,
    eventTypeId: et.id,
    notes: req.notes,
    language: req.language ?? chooseLanguage({ eventType: et, org: et.organization }),
    rescheduledFromId: replaces?.id,
    enteredById: enteredBy?.userId ?? replaces?.enteredById,
    seriesId: seriesId ?? replaces?.seriesId,
    requestKey,
    intakeAnswers: answers,
    followUpAllowed: req.followUpAllowed,
    attendees: {
      create: [
        { name: req.name, email: req.email, company: req.company || null, phone: req.phone, phoneKey: req.phone ? phoneKey(req.phone) || null : null, timeZone: req.timeZone },
        ...req.guests.map((g) => ({ name: g.name ?? g.email, email: g.email, timeZone: req.timeZone, isGuest: true })),
      ],
    },
  }) satisfies Partial<Prisma.BookingUncheckedCreateInput>;

/** Der vollste Gruppentermin zu dieser Zeit, in dem noch genug Plätze frei sind. „full“: Es gibt welche, aber keinen mit genug Platz. */
async function sessionWithRoom(tx: Prisma.TransactionClient, et: LoadedEventType, req: Request, onlyHosts?: string[]) {
  const sessions = await sessionsBetween(et.id, req.start, new Date(req.start.getTime() + 1), tx);
  const allowed = sessions.filter((s) => !onlyHosts || onlyHosts.includes(s.hostId));
  return allowed.find((s) => seatsLeft(et.seats, s.taken) > req.guests.length) ?? (allowed.length ? "full" : null);
}

/** Wollen viele im selben Moment dasselbe, kommen sie der Reihe nach dran, ohne den anderen die Verbindungen zur Datenbank wegzunehmen. */
const transactionInTurn = <T>(key: string, work: (tx: Prisma.TransactionClient) => Promise<T>) => inTurn(key, () => db.$transaction(work));

/** So lange wird höchstens gewartet, bis der Kalendereintrag steht, den gerade jemand anderes anlegt */
const JOIN_WAIT_MS = 12_000;
const JOIN_RETRY_MS = 250;

/**
 * Kommt zu einem Gruppentermin dazu, den es zu dieser Zeit schon gibt. Der Kalender muss dafür nicht gefragt werden, dort
 * steht er schon. null = Zu dieser Zeit kommt noch niemand, "full" = Es sind nicht mehr genug Plätze frei.
 */
async function join(et: LoadedEventType, req: Request, opts: CreateOptions & { replaces?: BookingDetails }): Promise<BookingDetails | "full" | null> {
  const { replaces, onlyHosts, enteredBy, movedBy, seriesId } = opts;
  const giveUpAt = Date.now() + JOIN_WAIT_MS;
  const limited = limitedCustomer(et, req, opts);
  const { earliest, latest } = joinWindow(et);
  if (req.start.getTime() < earliest || req.start.getTime() >= latest) return null;
  for (;;) {
    const result = await transactionInTurn(et.id, async (tx) => {
      await lock(tx, et.id, [], limited && customerKey(et, limited));
      const session = await sessionWithRoom(tx, et, req, onlyHosts);
      if (!session || session === "full") return session;
      if (session.busyUntil && session.busyUntil > new Date()) return "wait";
      const shared = await tx.booking.findFirstOrThrow({ where: { groupId: session.id, status: "CONFIRMED" }, select: SHARED });
      if (limited) await checkOpenLimit(tx, et, limited);
      if (replaces) await makeWay(tx, replaces, shared, false, true);
      const booking = await tx.booking.create({ data: { ...shared, ...contents(et, req, opts) }, include: BOOKING_DETAILS });
      return { booking, jobIds: await settle(tx, booking, { replaces, by: enteredBy ?? movedBy, inSeries: !!seriesId }) };
    });
    if (!result || result === "full") return result;
    if (result !== "wait") {
      if (replaces) for (const id of [replaces.hostId, ...replaces.coHostIds]) forgetBusy(id);
      await runSoon(result.jobIds);
      return result.booking;
    }
    if (Date.now() > giveUpAt) throw new CustomerError((tx) => tx.calendarFailed, 502);
    await new Promise((resolve) => setTimeout(resolve, JOIN_RETRY_MS));
  }
}

/** Eine feste Buchung muss danach noch in den Kalender (`started`), bei einer Anfrage gehen nur die Mails raus. */
type Reserved = { booking: BookingDetails; started?: Started; jobIds?: number[] };

/** Trägt die Buchung ein, wenn die Zeit bei allen Gastgebern noch frei ist. Liefert sonst null. */
async function reserve(et: LoadedEventType, req: Request, { hostIds, nextTurn }: Team, opts: ReserveOptions) {
  const { replaces, asRequest, group } = opts;
  const [hostId, ...coHostIds] = hostIds;
  const limited = limitedCustomer(et, req, opts);
  const time = { startTime: req.start, endTime: req.end, hostId, coHostIds, hostWished: !!opts.hostWished };
  return transactionInTurn(group ? et.id : hostId, async (tx): Promise<Reserved | null> => {
    // Gleichzeitige Buchungen laufen nacheinander: Sperre pro Gastgeber, mit Limit und bei Gruppen auch pro Meeting-Typ, zuletzt pro Kunde
    await lock(tx, et.maxPerDay || et.maxPerWeek || group || replaces?.groupId ? et.id : null, hostIds, limited && customerKey(et, limited));
    if (limited) await checkOpenLimit(tx, et, limited);
    if (group) {
      const session = await sessionWithRoom(tx, et, req, opts.onlyHosts);
      if (session && (session !== "full" || !mayRunTwice(et))) return null;
    }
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
            ...contents(et, req, opts),
            ...(asRequest ? { status: "PENDING", approvalToken: randomBytes(24).toString("base64url") } : {}),
            ...(group ? { groupId: newGroupId(), calendarBusyUntil: calendarBusyUntil() } : {}),
          },
          include: BOOKING_DETAILS,
        });
    if (!asRequest) return { booking, started: await begin(tx, booking, { replacesId: replaces?.id, by: opts.enteredBy ?? opts.movedBy, inSeries: !!opts.seriesId || undefined }) };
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
 * verschoben, klappt es nur einmal. `joins`: Den neuen Termin gibt es schon, für ihn kam niemand neu an die Reihe.
 */
async function makeWay(
  tx: Prisma.TransactionClient,
  old: BookingDetails,
  { startTime, endTime, hostId, coHostIds, hostWished = false }: { startTime: Date; endTime: Date; hostId: string; coHostIds: string[]; hostWished?: boolean },
  asRequest: boolean,
  joins = false,
) {
  if (old.status === "PENDING") {
    // Eine offene Anfrage bekommt nur eine andere Zeit, der Link des Kunden bleibt gültig. Die Frist beginnt von vorn.
    const { count } = await tx.booking.updateMany({ where: { id: old.id, status: "PENDING" }, data: { startTime, endTime, hostId, coHostIds, hostWished, createdAt: new Date(), requestRemindedAt: null } });
    if (!count) throw new CustomerError((tx) => tx.requestChanged, 409);
  } else if (asRequest) {
    // Der feste Termin gilt weiter, bis ein Gastgeber der neuen Zeit zustimmt. Hat er eben schon einer anderen zugestimmt,
    // gibt es ihn nicht mehr, und aus einem Termin würden zwei.
    const still = await tx.$queryRaw<unknown[]>`SELECT 1 FROM "Booking" WHERE "id" = ${old.id} AND "status" = 'CONFIRMED' FOR UPDATE`;
    if (!still.length) throw new CustomerError((tx) => tx.bookingChanged, 409);
    const open = await tx.booking.count({ where: { rescheduledFromId: old.id, status: "PENDING" } });
    if (open) throw new CustomerError((tx) => tx.requestPending, 409);
    return;
  } else {
    const { count } = await tx.booking.updateMany({ where: unchanged(old), data: { status: "CANCELLED", cancelledAt: new Date() } });
    if (!count) throw new CustomerError((tx) => tx.bookingChanged, 409);
  }
  if (joins || old.hostId !== hostId) await leaveTurn(tx, old);
}

function checkDeadline(booking: BookingDetails) {
  const deadline = changeDeadline(booking);
  if (new Date() < deadline) return;
  const timeZone = booking.attendees.find((a) => !a.isGuest)?.timeZone ?? "Europe/Berlin";
  throw new CustomerError((tx) => tx.tooLate(formatDateTime(deadline, timeZone, tx.locale)), 403);
}

const findByToken = (manageToken: string) => db.booking.findUnique({ where: { manageToken }, include: BOOKING_DETAILS });
const isOver = (booking: BookingDetails) => booking.status === "CANCELLED" || booking.status === "DECLINED";

/**
 * Sagt einen Termin ab oder zieht eine Anfrage zurück. `by` = wer aus dem Team es war; fehlt es, war es der Kunde.
 * `inSeries`: Es trifft mehrere Termine einer Serie, darüber informiert eine einzige Mail (siehe src/lib/series.ts).
 */
export async function cancelBooking(manageToken: string, { by, reason, inSeries }: { by?: Actor; reason?: string; inSeries?: boolean } = {}) {
  const booking = await findByToken(manageToken);
  if (!booking) throw new CustomerError((tx) => tx.bookingNotFound, 404);
  if (isOver(booking)) return booking;
  const closedBy = by ? ("HOST" as const) : ("CUSTOMER" as const);
  if (booking.status === "PENDING") {
    const declined = await declineRequest(booking, { closedBy, by, reason });
    if (by) await noteBooking(booking, by, both(`hat die Anfrage für den ${at(booking.startTime)} abgelehnt`, `declined the request for ${at(booking.startTime)}`));
    return declined;
  }
  if (booking.startTime <= new Date()) throw new CustomerError((tx) => tx.bookingStarted);
  if (!by) checkDeadline(booking);
  const cancelReason = reason?.trim() || null;
  const change = { status: "CANCELLED" as const, cancelledAt: new Date(), cancelReason, closedBy };
  const cancelled = { ...booking, ...change };
  const hosts = await hostsOf(booking);

  const jobIds = await db.$transaction(async (tx) => {
    if (booking.groupId) await lock(tx, booking.eventTypeId);
    // Nur eine Absage zählt, auch wenn Kunde und Gastgeber gleichzeitig absagen
    const [current] = await tx.booking.updateManyAndReturn({ where: { id: booking.id, status: "CONFIRMED" }, data: change });
    if (!current) return null;
    await leaveTurn(tx, booking);
    await closeMoveRequests(tx, booking, closedBy);
    return enqueue(tx, booking.organizationId, [
      // Aufgeräumt wird, wo der Termin jetzt steht. Vielleicht hat ihn eben jemand übernommen.
      ...(await leaveJobs(tx, { ...booking, ...current }, inSeries)),
      ...(inSeries ? [] : mailJobs(cancelled, hosts, { type: "cancelled", by, reason: cancelReason ?? undefined }, { taken: await takenIn(tx, booking) })),
      ...(await webhookJobs(tx, booking.organizationId, [{ event: "booking.cancelled", data: bookingPayload(cancelled) }])),
    ]);
  });
  if (!jobIds) return cancelled;
  for (const { id } of hosts) forgetBusy(id);
  await runSoon(jobIds);
  if (by) await noteBooking(booking, by, booking.groupId ? both(`hat einen Teilnehmer vom Termin am ${at(booking.startTime)} abgemeldet`, `removed a participant from the appointment on ${at(booking.startTime)}`) : both(`hat den Termin am ${at(booking.startTime)} abgesagt`, `cancelled the appointment on ${at(booking.startTime)}`));
  return cancelled;
}

type Moved = Pick<BookingDetails, "id" | "groupId" | "status" | "hostId" | "coHostIds" | "startTime" | "endTime" | "googleEventId" | "calendarUid">;

/** Eine Buchung als „wird gerade verschoben“: ihre Zeit zählt bei allen Beteiligten als frei. */
export async function movedBooking(b: Moved): Promise<MovedBooking> {
  const [people, others] = await Promise.all([db.attendee.count({ where: { bookingId: b.id } }), othersIn(db, b)]);
  // Eine Anfrage steht noch in keinem Kalender. Was dort zur selben Zeit steht, ist etwas anderes. Und ein Gruppentermin
  // findet weiter statt, wenn nur ein Kunde wechselt.
  const hostIds = b.status === "PENDING" || others ? [] : [b.hostId, ...b.coHostIds];
  return { id: b.id, people, hostIds, start: b.startTime, end: b.endTime, eventId: b.googleEventId, uid: b.calendarUid };
}

type MoveOptions = {
  /** Wer aus dem Team es ist. Fehlt bei Kunden und über die REST-API. */
  by?: Actor;
  /** Das eigene Team braucht keine Bestätigung und keine Frist */
  byTeam?: boolean;
  /** Auch zu Zeiten, die Kunden nicht angeboten bekommen */
  anyTime?: boolean;
  /** Der Kunde hat neu gewählt, bei wem der Termin ist. Leer = egal, ohne Angabe bleibt es beim bisherigen Wunsch */
  host?: string;
};

/**
 * Verschiebt eine Buchung: Die neue ersetzt die alte in einem Schritt, mit allen Prüfungen.
 * Klappt das nicht, bleibt die alte bestehen. Kommt derselbe Wunsch noch einmal, weil die Antwort verloren ging, wartet
 * er auf den ersten und liefert dasselbe Ergebnis.
 */
export function rescheduleBooking(manageToken: string, newStart: Date, options: MoveOptions = {}) {
  return inTurn(`verschieben ${manageToken}`, () => move(manageToken, newStart, options));
}

/** Schon auf diese Zeit verschoben, oder Kunden haben das schon angefragt */
const movedTo = (old: BookingDetails, start: Date, byTeam: boolean) =>
  db.booking.findFirst({ where: { rescheduledFromId: old.id, startTime: start, status: { in: byTeam ? ["CONFIRMED"] : ["CONFIRMED", "PENDING"] } }, include: BOOKING_DETAILS });

async function move(manageToken: string, newStart: Date, { by, byTeam = !!by, anyTime = false, host }: MoveOptions) {
  const old = await findByToken(manageToken);
  if (!old) throw new CustomerError((tx) => tx.bookingNotFound, 404);
  const before = await movedTo(old, newStart, byTeam);
  if (before) return finishNow(before);
  if (isOver(old)) throw new CustomerError((tx) => tx.bookingCancelled, 409);
  if (old.startTime < new Date()) throw new CustomerError((tx) => tx.bookingOver);
  if (old.startTime.getTime() === newStart.getTime()) {
    // Eine offene Anfrage behält beim Ändern ihren Link, hier kommt also derselbe Wunsch noch einmal an
    if (old.status === "PENDING" && !byTeam) return old;
    throw new CustomerError((tx) => tx.sameTime);
  }
  if (!byTeam && old.status === "CONFIRMED") checkDeadline(old);
  const et = await loadEventTypeOf(old, { forTeam: anyTime });
  if (!et) throw new CustomerError((tx) => tx.eventTypeGone, 404);
  const main = old.attendees.find((a) => !a.isGuest) ?? old.attendees[0];
  if (!main) throw new CustomerError((tx) => tx.bookingNotFound, 404);
  const moved = await book(
    anyTime ? atAnyTime(et) : et,
    {
      start: newStart,
      name: main.name,
      email: main.email,
      company: main.company,
      phone: main.phone,
      timeZone: main.timeZone,
      guests: old.attendees.flatMap((a) => (a.isGuest && a.email ? { email: a.email, name: a.name !== a.email ? a.name : undefined } : [])),
      notes: old.notes ?? undefined,
      language: old.language,
      followUpAllowed: old.followUpAllowed,
    },
    { ...wishAfterMove(et, old, host), replaces: old, approved: byTeam, movedBy: by, answers: old.intakeAnswers ? readAnswers(old.intakeAnswers) : undefined },
  );
  // Was Kunden selbst verschieben, steht nicht im Protokoll. Über die REST-API gibt es niemanden zu nennen.
  if (byTeam) await noteBooking(moved, by ?? {}, both(`hat ${old.groupId ? "einen Teilnehmer" : "den Termin"} vom ${at(old.startTime)} auf den ${at(newStart)} ${old.groupId ? "umgebucht" : "verschoben"}`, `moved ${old.groupId ? "a participant" : "the appointment"} from ${at(old.startTime)} to ${at(newStart)}`));
  return moved;
}
