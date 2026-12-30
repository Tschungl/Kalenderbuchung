import { randomUUID } from "crypto";
import type { BookingStatus, ClosedBy, Prisma } from "@prisma/client";
import { appUrl } from "@/lib/appUrl";
import { rankRoundRobin } from "@/lib/availability";
import { bookingMails, seriesMails, type Actor, type BookingEvent, type GroupMail, type SeriesEvent } from "@/lib/bookingMails";
import { forgetBusy } from "@/lib/busyCache";
import { LostEntry, createCalendarEvent, placeOf } from "@/lib/calendar";
import { planConference, type ConferencePlan } from "@/lib/conference";
import { db } from "@/lib/db";
import { OLDEST_FIRST, groupTitle, groupUrl, othersIn, sharing, takenIn } from "@/lib/group";
import { answerLines, answersBesides, answersIn, phoneAnswer, readAnswers } from "@/lib/intake";
import { bookingPayload } from "@/lib/integrations/webhooks";
import { enqueue, runSoon, webhookJobs, type NewJob } from "@/lib/jobs";
import { withoutLinks } from "@/lib/links";
import { lock } from "@/lib/lock";
import { seatsOf } from "@/lib/seats";
import { CustomerError } from "@/lib/texts/errors";
import { appointmentSubject } from "@/lib/subject";
import { mailTexts } from "@/lib/texts/mail";
import { pageTexts } from "@/lib/texts/page";
import { teamTexts } from "@/lib/texts/team";
import { voiceOf } from "@/lib/texts/voice";
import { inLanguage } from "@/lib/translation";

/** Was zu einer Buchung außerhalb der eigenen Datenbank gehört: Kalender, Videokonferenz, Mails und Webhooks. */

/** Was Mails, Webhooks und das Aufräumen über eine Buchung wissen müssen */
export const BOOKING_DETAILS = { eventType: true, organization: true, attendees: true, host: true } satisfies Prisma.BookingInclude;
export type BookingDetails = Prisma.BookingGetPayload<{ include: typeof BOOKING_DETAILS }>;

/**
 * Der Termin zu einer Kennung: eine einzelne Buchung oder, mit der Kennung einer Gruppe, der ganze Gruppentermin. Für ihn
 * steht dann seine älteste feste Buchung.
 */
export async function findAppointment(organizationId: string, id: string): Promise<{ booking: BookingDetails; whole: boolean } | null> {
  const booking = await db.booking.findFirst({ where: { id, organizationId }, include: BOOKING_DETAILS });
  if (booking) return { booking, whole: false };
  const first = await db.booking.findFirst({ where: { groupId: id, organizationId, status: "CONFIRMED" }, include: BOOKING_DETAILS, orderBy: OLDEST_FIRST });
  return first && { booking: first, whole: true };
}

/** Alle festen Buchungen mit demselben Kalendereintrag, die älteste zuerst. Ohne Gruppe ist es nur eine. */
export const bookingsSharing = (booking: { id: string; groupId: string | null }, client: Prisma.TransactionClient = db) =>
  client.booking.findMany({ where: { ...sharing(booking), status: "CONFIRMED" }, include: BOOKING_DETAILS, orderBy: OLDEST_FIRST });

/**
 * Trifft einen festen Termin nur, solange er noch so ist wie gelesen. Hat ihn inzwischen jemand übernommen, verschoben oder
 * gerade erst in den Kalender eingetragen, bliebe sonst der neue Eintrag dort für immer stehen.
 */
export const unchanged = ({ id, hostId, startTime, googleEventId }: Pick<BookingDetails, "id" | "hostId" | "startTime" | "googleEventId">) =>
  ({ id, status: "CONFIRMED", hostId, startTime, googleEventId }) satisfies Prisma.BookingWhereInput;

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

/** Mails an alle Beteiligten. `group` nur bei Gruppenterminen: wie viele kommen und wer die Mails bekommt */
export function mailJobs(booking: BookingDetails, hosts: BookingDetails["host"][], event: BookingEvent, group?: GroupMail): NewJob[] {
  // Eine Mail an die Gastgeber über die ganze Gruppe stimmt auch noch, wenn ein einzelner Kunde absagt
  const onlyIf = group?.only === "hosts" ? undefined : { bookingId: booking.id, status: VALID_WHILE[event.type] };
  const expiresAt = event.type === "followUp" ? undefined : event.type === "reminder" ? booking.startTime : booking.endTime;
  return bookingMails({ ...booking, hosts }, event, group).map((mail) => ({ kind: "mail", payload: { ...mail, onlyIf }, expiresAt }));
}

/** Mails zu etwas, das alle Buchungen eines Termins betrifft. Gastgeber bekommen auch bei Gruppen nur eine. */
export function mailJobsForAll(bookings: BookingDetails[], hosts: BookingDetails["host"][], event: BookingEvent): NewJob[] {
  const [first] = bookings;
  if (!first?.groupId) return bookings.flatMap((b) => mailJobs(b, hosts, event));
  const taken = bookings.reduce((sum, b) => sum + seatsOf(b), 0);
  return [...bookings.flatMap((b) => mailJobs(b, hosts, event, { only: "customers" })), ...mailJobs(first, hosts, event, { only: "hosts", taken })];
}

/** Eine Mail an jeden Beteiligten über mehrere Termine einer Serie auf einmal, der früheste zuerst */
export async function seriesMailJobs(bookings: BookingDetails[], event: SeriesEvent): Promise<NewJob[]> {
  const last = bookings.at(-1)!;
  // Sagt jemand „alle folgenden“ ab, ist der letzte immer dabei
  const onlyIf = { bookingId: last.id, status: VALID_WHILE[event.type] };
  const withHosts = await Promise.all(bookings.map(async (b) => ({ ...b, hosts: await hostsOf(b) })));
  return seriesMails(withHosts, event).map((mail) => ({ kind: "mail", payload: { ...mail, onlyIf }, expiresAt: last.endTime }));
}

/** Löscht, was zu einer Buchung in Kalender und Zoom steht. `quiet`: Der Kalender verschickt dafür keine Absage. */
export function cleanupJobs(b: Pick<BookingDetails, "hostId" | "googleEventId" | "calendarProvider" | "calendarAccountId" | "calendarId" | "zoomMeetingId">, quiet?: boolean): NewJob[] {
  const jobs: NewJob[] = [];
  const place = placeOf(b);
  if (place) jobs.push({ kind: "calendar", payload: { ...place, quiet } });
  if (b.zoomMeetingId && !b.zoomMeetingId.startsWith("demo-")) jobs.push({ kind: "zoom", payload: { userId: b.hostId, meetingId: b.zoomMeetingId } });
  return jobs;
}

/** Schreibt in den Kalender, wie viele zu einem Gruppentermin kommen */
export const seatsJob = (groupId: string, { endTime }: { endTime: Date }): NewJob => ({ kind: "seats", payload: { groupId }, expiresAt: endTime });

/** Räumt auf, wenn eine Buchung wegfällt. Kommen zum selben Termin noch andere, ändert sich im Kalender nur die Anzahl. */
export async function leaveJobs(tx: Prisma.TransactionClient, booking: BookingDetails, quiet?: boolean): Promise<NewJob[]> {
  return booking.groupId && (await othersIn(tx, booking)) ? [seatsJob(booking.groupId, booking)] : cleanupJobs(booking, quiet);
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

/** Wie `giveBackTurn`, wenn ein Kunde wegfällt. Ein Gruppentermin findet weiter statt, solange andere kommen. */
export async function leaveTurn(tx: Prisma.TransactionClient, booking: BookingDetails) {
  if (!(await othersIn(tx, booking))) await giveBackTurn(tx, booking);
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

const MIN = 60_000;

/** Dieselben Buchungen haben eine neue Zeit: Erinnert wird von vorn, und alle Beteiligten erfahren davon. */
export async function movedJobs(tx: Prisma.TransactionClient, bookings: BookingDetails[], previousStart: Date, { now = new Date(), tell = true, ...how }: { by?: Actor; inCalendar?: boolean; now?: Date; tell?: boolean }) {
  const [first] = bookings;
  const ids = bookings.map((b) => b.id);
  // Was für die neue Zeit schon fällig wäre, erledigt die Mail zur Änderung
  const passed = first.organization.reminderOffsetsMin.filter((offsetMin) => first.startTime.getTime() - offsetMin * MIN <= now.getTime());
  await tx.reminderLog.deleteMany({ where: { bookingId: { in: ids } } });
  await tx.reminderLog.createMany({ data: ids.flatMap((bookingId) => passed.map((offsetMin) => ({ bookingId, offsetMin }))) });
  if (!tell) return [];
  return [
    ...mailJobsForAll(bookings, await hostsOf(first, tx), { type: "rescheduled", previousStart, ...how }),
    ...(await webhookJobs(tx, first.organizationId, bookings.map((b) => rescheduledEvent({ id: b.id, startTime: previousStart }, b)))),
  ];
}

/** Fällt ein Termin weg, erledigen sich auch offene Anfragen, ihn zu verschieben. */
export async function closeMoveRequests(tx: Prisma.TransactionClient, booking: BookingDetails, closedBy: ClosedBy) {
  const open = await tx.booking.findMany({ where: { rescheduledFromId: booking.id, status: "PENDING" }, include: BOOKING_DETAILS });
  for (const request of open) await closeRequest(tx, request, { closedBy });
}

/** Zoom-Meeting, das es für einen Termin schon gibt */
export type ZoomMeeting = { meetingId: string; joinUrl: string };

/** So lange kann ein Eintrag noch im Kalender auftauchen, auf dessen Antwort niemand mehr wartet */
export const IN_DOUBT_MS = 60_000;

/** Aufträge, die wegräumen, was ein gescheiterter Anlauf hinterlässt. Liefert die, die gleich laufen dürfen. */
async function leaveBehind(client: Prisma.TransactionClient, organizationId: string, jobs: NewJob[]) {
  await enqueue(client, organizationId, jobs.filter((job) => job.delayMs));
  return enqueue(client, organizationId, jobs.filter((job) => !job.delayMs));
}

const newRequestId = () => randomUUID().replaceAll("-", "");

type EntryOptions = {
  zoom?: ZoomMeeting;
  /** Der Kunde erfährt davon anders, siehe NewEvent */
  quiet?: boolean;
  /** Ohne Link zur Videokonferenz soll auch kein Eintrag entstehen */
  linkNeeded?: boolean;
  /** Kennung des Eintrags, damit ein zweiter Anlauf findet, was der erste schon angelegt hat */
  requestId?: string;
  /** Hält ein neues Zoom-Meeting fest, bevor es im Kalender steht */
  onZoom?: (zoom: ZoomMeeting) => Promise<unknown>;
  /** Es folgt noch ein Anlauf: Was schon entstanden ist, bleibt dafür stehen */
  unfinished?: boolean;
  /** Hier hinein kommen Aufträge zum Aufräumen, wenn es nicht klappt. Ohne Angabe laufen sie von selbst. */
  leftovers?: NewJob[];
};

/**
 * Legt Videokonferenz (Zoom) und Kalender-Eintrag (Google oder Outlook) an und liefert, was davon an der Buchung
 * steht. Schlägt etwas fehl, bleibt nichts davon übrig.
 */
export async function enterInCalendar(booking: BookingDetails, { zoom, quiet, linkNeeded, requestId = newRequestId(), onZoom, unfinished, leftovers }: EntryOptions = {}) {
  const { host: organizer, eventType: et, startTime: start, endTime: end, groupId } = booking;
  const [, ...coHosts] = await hostsOf(booking);
  const customer = booking.attendees.find((a) => !a.isGuest) ?? booking.attendees[0];
  const guests = booking.attendees.filter((a) => a !== customer);
  // Den Kalender-Eintrag sehen alle Eingeladenen
  const voice = voiceOf(booking.language, booking.organization.salutation);
  const answers = readAnswers(booking.intakeAnswers);
  const number = customer.phone ?? phoneAnswer(et.intake, answers);
  const company = customer.company && `${pageTexts(voice).company}: ${customer.company}`;
  const phone = number && `${pageTexts(voice).location.PHONE}: ${number}`;
  // Was der Kunde angegeben hat, steht mit im Kalender und bei Zoom
  const details = [booking.notes, company, phone, answerLines(answersIn(et, answersBesides(number, answers), voice)).join("\n")].filter(Boolean).join("\n\n") || undefined;
  // Google und Microsoft schicken den Eintrag im Namen des Gastgebers an jede Adresse, die im Formular steht. Ohne die
  // Links lässt sich darüber keine Werbung verschicken. Was das Team selbst einträgt, bleibt, wie es ist.
  const safe = details && withoutLinks(details, "[Link]");
  const shown = booking.enteredById || safe === details ? details : `${safe}\n\n${mailTexts(voice).linksHidden}`;
  let conference: ConferencePlan | undefined;
  try {
    conference = await planConference(et, organizer.id, {
      topic: groupId ? et.title : appointmentSubject(booking),
      start,
      durationMin: (end.getTime() - start.getTime()) / 60_000,
      timeZone: organizer.timeZone,
      agenda: groupId ? undefined : details,
      phone: groupId ? undefined : phone,
      seed: booking.id,
    }, zoom, linkNeeded);
    if (conference.zoomMeetingId && !zoom) await onZoom?.({ meetingId: conference.zoomMeetingId, joinUrl: conference.meetingUrl! });
    // Bei Gruppen sehen den Eintrag nur die Gastgeber. Wer kommt, steht im Dashboard und bleibt dort aktuell.
    const content = groupId
      ? { summary: groupTitle(et, (await takenIn(db, booking)) ?? 0, organizer.language), details: [`${teamTexts(organizer.language)("Teilnehmer", "Participants")}: ${groupUrl(groupId)}`], people: coHosts }
      : {
          summary: appointmentSubject(booking),
          // Absagen soll nur können, wer gebucht hat
          details: [inLanguage(et, voice).customerNote, shown, guests.length ? null : `${mailTexts(voice).change}: ${appUrl()}/booking/${booking.manageToken}`],
          people: [customer, ...guests, ...coHosts],
        };
    const event = await createCalendarEvent(organizer.id, {
      summary: content.summary,
      description: [conference.descriptionLine, ...content.details].filter(Boolean).join("\n\n"),
      start,
      end,
      timeZone: organizer.timeZone,
      attendees: content.people.flatMap(({ email, name }) => (email ? { email, displayName: name === email ? undefined : (name ?? undefined) } : [])),
      withMeet: conference.withMeet,
      location: conference.location,
      requestId,
      quiet,
      resumed: unfinished,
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
    if (!unfinished) {
      const left = conference?.zoomMeetingId && !zoom ? cleanupJobs({ ...booking, googleEventId: null, zoomMeetingId: conference.zoomMeetingId }) : [];
      // Sollte der Eintrag doch entstanden sein, nimmt ihn der Minutentakt wieder heraus. Sofort wäre zu früh, vielleicht kommt er erst noch.
      if (err instanceof LostEntry) left.push({ kind: "calendar", payload: err.place, delayMs: IN_DOUBT_MS });
      if (leftovers) leftovers.push(...left);
      else await runSoon(await leaveBehind(db, booking.organizationId, left));
    }
    throw new CustomerError((tx) => tx.calendarFailed, 502);
  }
}

type News = {
  /** Bisheriger Termin, an dessen Stelle dieser tritt */
  replaces?: BookingDetails;
  /** Wer aus dem Team ihn eingetragen oder verschoben hat */
  by?: Actor;
  /** Wer die Anfrage bestätigt hat */
  approvedBy?: Partial<Actor>;
  /** Der Termin stand schon einmal fest, nur sein Eintrag im Kalender wurde gelöscht */
  again?: boolean;
  /** Er entsteht mit einer ganzen Serie. Über sie informiert eine einzige Mail (siehe src/lib/series.ts). */
  inSeries?: boolean;
};

/** Mails und Webhooks, sobald ein Termin feststeht */
async function newsJobs(tx: Prisma.TransactionClient, booking: BookingDetails, { replaces, by, approvedBy, again, inSeries }: News): Promise<NewJob[]> {
  // Die Kunden einer Gruppe stehen nicht im Kalender und haben von dort auch keine Absage bekommen. Nur die Anzahl kann
  // sich geändert haben, während der Eintrag entstand.
  if (again && booking.groupId) return [seatsJob(booking.groupId, booking)];
  const event: BookingEvent = replaces ? { type: "rescheduled", previousStart: replaces.startTime, approvedBy, by } : again ? { type: "restored" } : { type: "created", approvedBy, by };
  return [
    ...(inSeries ? [] : mailJobs(booking, await hostsOf(booking, tx), event, { taken: await takenIn(tx, booking) })),
    ...(again ? [] : await webhookJobs(tx, booking.organizationId, changeEvents(booking, replaces))),
  ];
}

/** Ein Kunde kommt zu einem Gruppentermin dazu, der schon im Kalender steht. */
export async function settle(tx: Prisma.TransactionClient, booking: BookingDetails, news: Pick<News, "replaces" | "by" | "inSeries">) {
  const { replaces } = news;
  if (replaces) await closeMoveRequests(tx, replaces, "HOST");
  return enqueue(tx, booking.organizationId, [
    ...(await newsJobs(tx, booking, news)),
    ...(booking.groupId ? [seatsJob(booking.groupId, booking)] : []),
    ...(replaces ? await leaveJobs(tx, replaces) : []),
  ]);
}

/**
 * Ein Termin, der schon reserviert ist, aber noch nicht im Kalender steht. Das hält eine Nacharbeit fest, bis er fertig ist:
 * Stürzt die App in diesen Sekunden ab, bringt ihn der Minutentakt zu Ende (siehe src/lib/unfinished.ts).
 */
export type Unfinished = Pick<News, "by" | "approvedBy" | "inSeries"> & {
  bookingId: string;
  /** Kennung des Eintrags im Kalender, für alle Anläufe dieselbe */
  requestId: string;
  /** Bei wem und wann er entstehen sollte */
  hostId: string;
  start: string;
  end: string;
  replacesId?: string;
  /** Der Eintrag wurde im Kalender gelöscht und entsteht neu. So stand es vorher an der Buchung. */
  again?: { googleEventId: string | null; calendarGoneAt: string | null; calendarGoneMailedAt: string | null };
  zoom?: ZoomMeeting;
};
export type Started = Unfinished & { jobId: number };

/** Länger dauert es nie, bis Zoom und Kalender geantwortet haben. Danach gilt der Vorgang als abgebrochen. */
const ABANDONED_AFTER_MS = 3 * 60_000;

/** Gehört in dieselbe Transaktion, die den Termin reserviert. Danach macht ihn `complete` fest. */
export async function begin(tx: Prisma.TransactionClient, booking: BookingDetails, work: Pick<Unfinished, "by" | "approvedBy" | "inSeries" | "replacesId" | "again" | "zoom">): Promise<Started> {
  const { id: bookingId, organizationId, hostId, startTime, endTime } = booking;
  const unfinished: Unfinished = { ...work, bookingId, hostId, start: startTime.toISOString(), end: endTime.toISOString(), requestId: newRequestId() };
  const [jobId] = await enqueue(tx, organizationId, [{ kind: "finish", payload: unfinished, delayMs: ABANDONED_AFTER_MS }]);
  return { ...unfinished, jobId };
}

/** Wer den Auftrag löscht, bringt die Sache zu Ende. So kommt keine Mail doppelt, auch wenn der Minutentakt gerade übernommen hat. */
export const claimEnd = async (tx: Prisma.TransactionClient, jobId: number) => (await tx.job.deleteMany({ where: { id: jobId } })).count > 0;

/**
 * Nimmt einen Termin zurück, der nicht in den Kalender kommt: Danach ist alles wie vorher. `leftovers` räumen auf, was schon
 * entstanden ist. Liefert false, wenn ihn inzwischen ein anderer Anlauf zu Ende gebracht hat.
 */
export async function takeBack(booking: Pick<BookingDetails, "id" | "groupId" | "organizationId">, { jobId, replacesId, approvedBy, again }: Started, leftovers: NewJob[]): Promise<boolean> {
  const jobIds = await db.$transaction(async (tx) => {
    if (!(await claimEnd(tx, jobId))) return null;
    if (again) await tx.booking.updateMany({ where: { ...sharing(booking), status: "CONFIRMED" }, data: { ...again, calendarBusyUntil: null } });
    // Bei einer Anfrage bleibt sie offen
    else if (approvedBy) await tx.booking.updateMany({ where: { id: booking.id, status: "CONFIRMED" }, data: { status: "PENDING" } });
    else await tx.booking.deleteMany({ where: { id: booking.id } });
    // Seine Zeit ist noch frei: Der bisherige Eintrag bleibt im Kalender, bis der neue steht
    if (replacesId) await tx.booking.updateMany({ where: { id: replacesId, status: "CANCELLED" }, data: { status: "CONFIRMED", cancelledAt: null } });
    return leaveBehind(tx, booking.organizationId, leftovers);
  });
  if (jobIds) await runSoon(jobIds);
  return !!jobIds;
}

/**
 * Macht einen Termin fest: Er kommt in den Kalender, danach gehen Mails und Webhooks raus. Schlägt etwas fehl, wird alles
 * zurückgenommen, außer wenn noch ein Anlauf folgt (`retries`).
 */
export async function complete(booking: BookingDetails, started: Started, { replaces, retries }: { replaces?: BookingDetails; retries?: boolean } = {}): Promise<BookingDetails> {
  const { jobId, ...work } = started;
  const { by, approvedBy, inSeries, requestId, zoom } = work;
  const again = !!work.again;
  const { hostId, startTime } = booking;
  const hosts = await hostsOf(booking);
  let entry: Awaited<ReturnType<typeof enterInCalendar>> | undefined;
  const leftovers: NewJob[] = [];
  let jobIds: number[];
  let stillWanted = true;
  try {
    entry = await enterInCalendar(booking, {
      leftovers,
      zoom,
      quiet: inSeries,
      requestId,
      unfinished: retries,
      onZoom: (meeting) => db.job.updateMany({ where: { id: jobId }, data: { payload: { ...work, zoom: meeting } as Prisma.InputJsonValue } }),
    });
    const eventData = { ...entry, calendarBusyUntil: null };
    Object.assign(booking, eventData);
    jobIds = await db.$transaction(async (tx) => {
      if (booking.groupId || replaces?.groupId) await lock(tx, booking.eventTypeId);
      if (!(await claimEnd(tx, jobId))) {
        // Ein anderer Anlauf war schneller. Hat er denselben Eintrag, ist alles erledigt, sonst muss unserer weg.
        const settled = await tx.booking.findUnique({ where: { id: booking.id }, select: { googleEventId: true, zoomMeetingId: true } });
        stillWanted = settled?.googleEventId === booking.googleEventId;
        const ownZoom = settled?.zoomMeetingId === booking.zoomMeetingId ? null : booking.zoomMeetingId;
        return stillWanted ? [] : enqueue(tx, booking.organizationId, cleanupJobs({ ...booking, zoomMeetingId: ownZoom }));
      }
      const { count } = await tx.booking.updateMany({ where: { ...sharing(booking), status: "CONFIRMED", hostId, startTime, googleEventId: null }, data: eventData });
      stillWanted = count > 0;
      if (replaces) await closeMoveRequests(tx, replaces, "HOST");
      return enqueue(tx, booking.organizationId, [
        ...(stillWanted ? await newsJobs(tx, booking, { replaces, by, approvedBy, again, inSeries }) : cleanupJobs(booking)),
        ...(replaces ? await leaveJobs(tx, replaces) : []),
      ]);
    });
  } catch (err) {
    if (retries) throw err;
    if (entry) leftovers.push(...cleanupJobs({ ...booking, zoomMeetingId: zoom ? null : entry.zoomMeetingId }));
    if (!(await takeBack(booking, started, leftovers))) {
      const other = await db.booking.findUnique({ where: { id: booking.id }, include: BOOKING_DETAILS });
      const settled = other?.status === "CONFIRMED" ? other : null;
      // Steht der Termin, dann mit demselben Eintrag im Kalender. Weg muss nur ein zweites Zoom-Meeting.
      const surplus = leftovers.filter((job) => !settled || (job.kind === "zoom" && job.payload.meetingId !== settled.zoomMeetingId));
      await runSoon(await leaveBehind(db, booking.organizationId, surplus));
      // Eine Fehlermeldung wäre dann falsch
      if (settled) return settled;
    }
    if (err instanceof CustomerError) throw err;
    console.error("[booking] Termin konnte nicht angelegt werden", err);
    throw new CustomerError((tx) => tx.calendarFailed, 502);
  }
  for (const id of [...hosts.map((h) => h.id), ...(replaces ? [replaces.hostId, ...replaces.coHostIds] : [])]) forgetBusy(id);
  await runSoon(jobIds);
  if (stillWanted) return booking;
  // Während der Eintrag entstand, hat jemand abgesagt oder den Termin übergeben. Aufgeräumt ist schon.
  const current = await db.booking.findUnique({ where: { id: booking.id }, include: BOOKING_DETAILS });
  if (current?.status !== "CONFIRMED") throw new CustomerError((tx) => tx.cancelledMeanwhile, 409);
  return current;
}
