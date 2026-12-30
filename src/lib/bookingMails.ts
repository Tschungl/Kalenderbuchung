import type { ClosedBy, Language, LocationType } from "@prisma/client";
import { appUrl, bookAgainUrl } from "@/lib/appUrl";
import { minutesOf } from "@/lib/bookable";
import { bookingPath } from "@/lib/bookingStatus";
import { calendarFile, mailCalendarLinks } from "@/lib/calendarLinks";
import { changeDeadline, requestDeadline } from "@/lib/deadline";
import type { FollowUp } from "@/lib/followUp";
import { groupUrl } from "@/lib/group";
import { answersBesides, readAnswers } from "@/lib/intake";
import { formatDate, formatDateTime } from "@/lib/mail";
import { forTeam, renderMail, type AddressedMail, type MailBrand, type MailContent } from "@/lib/mailLayout";
import { mailTexts, type MailTexts } from "@/lib/texts/mail";
import { phoneLink } from "@/lib/phone";
import { seatsText } from "@/lib/seats";
import { withCompany } from "@/lib/subject";
import { LANGUAGES, langOf, voiceOf } from "@/lib/texts/voice";
import { inLanguage, translator } from "@/lib/translation";
import { lacksLink } from "@/lib/videoLink";

/** Alles, was in Mails zu einer Buchung vorkommt */
export type MailBooking = {
  id: string;
  /** Gesetzt bei Gruppenterminen: Kunden bekommen dann keine Einladung aus dem Kalender des Gastgebers */
  groupId: string | null;
  calendarUid: string | null;
  manageToken: string;
  enteredById?: string | null;
  /** Link für Gastgeber, um eine Anfrage zu beantworten */
  approvalToken: string | null;
  startTime: Date;
  endTime: Date;
  createdAt: Date;
  meetingUrl: string | null;
  /** Nachricht des Kunden */
  notes: string | null;
  /** Antworten auf die Fragen des Gastgebers */
  intakeAnswers: unknown;
  /** Sprache des Kunden und seiner Gäste */
  language: Language;
  eventType: { title: string; slug: string; active: boolean; durationMin: number; seats: number; language: Language | null; locationType: LocationType; locationValue: string | null; changeNoticeMin: number; customerNote: string | null; translation?: unknown };
  organization: MailBrand & { companyName: string | null; slug: string; salutation: string; language: Language | null; customDomain: string | null; domainVerifiedAt: Date | null };
  /** Der erste ist der Hauptgastgeber */
  hosts: MailHost[];
  attendees: { name: string; /** Fehlt, wenn das Team für jemanden ohne Adresse eingetragen hat */ email: string | null; company: string | null; phone: string | null; timeZone: string; isGuest: boolean }[];
};
export type MailHost = { id: string; name: string | null; email: string | null; timeZone: string; notifyBookings: boolean };

/** Nur bei Gruppenterminen */
export type GroupMail = {
  /** So viele Plätze sind nach der Änderung belegt */
  taken?: number;
  /** Was die ganze Gruppe betrifft, erfahren Kunden je Buchung und Gastgeber in einer einzigen Mail. */
  only?: "customers" | "hosts";
};

/** Wer aus dem Team etwas entschieden hat. Ohne `userId` kam die Entscheidung über einen Link oder die API. */
export type Actor = { userId?: string; name: string };
type By = Partial<Actor>;

export type BookingEvent =
  /** Anfrage, die ein Gastgeber noch bestätigen muss. Mit `previousStart` soll sie einen festen Termin verschieben. */
  | { type: "requested"; previousStart?: Date }
  /** Die Anfrage ist noch offen */
  | { type: "openRequest"; previousStart?: Date }
  /** Aus der Anfrage wurde nichts */
  | { type: "declined"; closedBy: ClosedBy; by?: By; reason?: string; previousStart?: Date }
  /**
   * `approvedBy` ist gesetzt, wenn der Termin aus einer Anfrage entstanden ist, `by`, wenn ihn jemand aus dem Team eingetragen
   * hat. `inSeries`: Von einer ganzen Serie kam nur dieser zustande.
   */
  | { type: "created"; approvedBy?: By; by?: Actor; inSeries?: boolean }
  /** Im Kalender gelöscht, auf Wunsch des Gastgebers wieder eingetragen */
  | { type: "restored" }
  /** `inCalendar`: Jemand hat ihn direkt im Kalender verschoben */
  | { type: "rescheduled"; previousStart: Date; approvedBy?: By; by?: Actor; inCalendar?: boolean }
  /** Jemand anderes aus dem Team übernimmt. `note` ist nur für diese Person gedacht. */
  | { type: "handedOver"; from: MailHost; by: Actor; note?: string; newVideoLink: boolean }
  /** `by` fehlt, wenn der Kunde selbst abgesagt hat */
  | { type: "cancelled"; by?: By; reason?: string }
  | { type: "reminder"; offsetMin: number }
  /** Nach dem Termin, nur an den Kunden */
  | { type: "followUp"; message: FollowUp };

/** Mehrere Termine einer Serie auf einmal. Eintragen und absagen kann sie nur das Team. */
export type SeriesEvent = { type: "created"; by: Actor } | { type: "cancelled"; by: Actor; reason?: string };

type RequestEvent = Extract<BookingEvent, { type: "requested" | "openRequest" | "declined" }>;
/** Noch steht nichts fest: Das geht nur die Person an, die angefragt hat, und die Gastgeber. */
const isRequest = (event: BookingEvent): event is RequestEvent => event.type === "requested" || event.type === "openRequest" || event.type === "declined";

/** Wer etwas selbst getan hat, braucht darüber keine Mail */
const doneBy = (event: BookingEvent) => (("by" in event && event.by) || ("approvedBy" in event && event.approvedBy) || undefined)?.userId;

/** Mails zu einem Ereignis an Kunde, mitgebuchte Gäste und Gastgeber. Antworten landen jeweils beim Gegenüber. */
export function bookingMails(b: MailBooking, event: BookingEvent, group: GroupMail = {}): AddressedMail[] {
  const theirs = forReader(b);
  const customer = b.attendees.find((a) => !a.isGuest) ?? b.attendees[0];
  if (!customer) return [];
  const mails: AddressedMail[] = [];
  const replyTo = b.hosts[0]?.email ?? undefined;
  const write = (to: string | null, content: () => MailContent, forGuest = false) => {
    if (!to) return;
    const written = content();
    mails.push({ to, replyTo, ...renderMail(written, b.organization), calendarFile: written.calendar && calendarFile(b, { forGuest }) });
  };
  if (event.type === "followUp") {
    write(customer.email, () => afterwards(theirs, event.message, customer));
    return mails;
  }
  if (group.only !== "hosts") {
    if (event.type !== "openRequest") write(customer.email, () => forCustomer(theirs, event, customer));
    if (!isRequest(event)) {
      for (const guest of b.attendees.filter((a) => a !== customer)) write(guest.email, () => forGuest(theirs, event, guest, customer), true);
    }
  }
  if (group.only === "customers") return mails;
  for (const host of b.hosts) {
    // Erinnerungen stellt die Organisation ein, und auf eine Anfrage muss jemand antworten. Beides geht immer raus,
    // genau wie ein Termin, den einem jemand anderes in den Kalender setzt.
    const entered = event.type === "created" && !!event.by;
    const wanted = host.notifyBookings || event.type === "reminder" || event.type === "handedOver" || entered || isRequest(event);
    if (!host.email || !wanted || doneBy(event) === host.id || event.type === "restored") continue;
    const answersTo = group.only === "hosts" ? undefined : (customer.email ?? undefined);
    mails.push({ to: host.email, replyTo: answersTo, ...renderMail(forHost(b, event, host, customer, group), forTeam(b.organization)) });
  }
  if (event.type === "handedOver" && event.from.email && doneBy(event) !== event.from.id) mails.push({ to: event.from.email, replyTo, ...renderMail(forPreviousHost(b, event, customer), forTeam(b.organization)) });
  return mails;
}

const hostName = (b: MailBooking) => b.hosts[0]?.name ?? b.organization.name;
const manageUrl = (b: MailBooking) => `${appUrl()}/booking/${b.manageToken}`;
const requestUrl = (b: MailBooking) => `${appUrl()}/booking/anfrage/${b.approvalToken}`;

/** Kunden und Gäste lesen auch, was der Gastgeber geschrieben hat, in ihrer Sprache */
const forReader = (b: MailBooking): MailBooking => ({ ...b, eventType: inLanguage(b.eventType, b.language) });

/** Texte für Kunden und Gäste */
const textsFor = (b: MailBooking) => mailTexts(voiceOf(b.language, b.organization.salutation));
const HOST = mailTexts("DU");

type Facts = NonNullable<MailContent["facts"]>;

/** Ort oder Link. Gibt es zu einer Videokonferenz keinen, steht da, von wem er kommt. */
function place(b: MailBooking, tx: MailTexts, missing = tx.linkFrom(hostName(b))): Facts {
  if (b.meetingUrl) return [{ label: tx.facts.video, value: b.meetingUrl, href: b.meetingUrl }];
  const { locationValue } = b.eventType;
  if (locationValue) return [{ label: tx.facts.place, value: locationValue }];
  return missing && lacksLink(b) ? [{ label: tx.facts.video, value: missing }] : [];
}

function times(b: MailBooking, event: BookingEvent, timeZone: string, tx: MailTexts): Facts {
  const previous = "previousStart" in event ? event.previousStart : undefined;
  return [
    { label: tx.facts.when, value: formatDateTime(b.startTime, timeZone, tx.locale) },
    ...(previous ? [{ label: event.type === "rescheduled" ? tx.facts.previous : tx.facts.current, value: formatDateTime(previous, timeZone, tx.locale) }] : []),
    { label: tx.facts.duration, value: tx.minutes(minutesOf(b)) },
  ];
}

const reasonFact = (event: BookingEvent, tx: MailTexts): Facts => ("reason" in event && event.reason ? [{ label: tx.facts.reason, value: event.reason }] : []);

/** Link zum Verschieben und Absagen. Nach Ablauf der Frist fällt er weg. */
function change(b: MailBooking, timeZone: string, tx: MailTexts) {
  const deadline = changeDeadline(b);
  if (deadline <= new Date()) return {};
  return {
    link: { label: tx.change, href: manageUrl(b) },
    note: b.eventType.changeNoticeMin > 0 ? tx.changeUntil(formatDateTime(deadline, timeZone, tx.locale)) : undefined,
  };
}

/** Bei Gruppen und Serien kommt keine Einladung vom Kalender des Gastgebers. */
const uninvited = (b: MailBooking, event: BookingEvent) => !!b.groupId || (event.type === "created" && !!event.inSeries);

/** Ohne Einladung lässt sich der Termin aus der Mail eintragen. */
const ownCalendar = (b: MailBooking, event: BookingEvent, tx: MailTexts, forGuest = false): MailContent["calendar"] =>
  uninvited(b, event) ? { title: tx.addToCalendar, links: mailCalendarLinks(b, { forGuest }), note: tx.calendarFile } : undefined;

/** Nachricht nach dem Termin, so wie sie der Gastgeber geschrieben hat */
function afterwards(b: MailBooking, { subject, text, linkLabel, linkUrl, askFirst }: FollowUp, { name }: { name: string }): MailContent {
  const tx = textsFor(b);
  const t = translator(b.eventType, b.language);
  return {
    lang: langOf(voiceOf(b.language, b.organization.salutation)),
    subject: t(subject),
    title: t(subject),
    greeting: tx.hello(name),
    paragraphs: t(text).split(/\n\s*\n/),
    ownText: true,
    action: linkUrl ? { label: t(linkLabel), href: linkUrl } : undefined,
    note: askFirst ? tx.followUpAgreed : undefined,
  };
}

function forCustomer(b: MailBooking, event: Exclude<BookingEvent, { type: "openRequest" | "followUp" }>, { name, timeZone }: MailBooking["attendees"][number]): MailContent {
  const tx = textsFor(b);
  const { title } = b.eventType;
  const hints = b.eventType.customerNote ?? undefined;
  const host = hostName(b);
  const what = tx.at(title, formatDateTime(b.startTime, timeZone, tx.locale));
  const { link, note } = change(b, timeZone, tx);
  const base = { lang: langOf(voiceOf(b.language, b.organization.salutation)), greeting: tx.hello(name), facts: times(b, event, timeZone, tx) };
  const bookAgain = (label: string) => (b.eventType.active ? { label, href: bookAgainUrl(b) } : undefined);
  switch (event.type) {
    case "requested":
      return {
        ...base,
        subject: `${tx.requested.subject}: ${what}`,
        title: event.previousStart ? tx.requested.newTime : tx.requested.title,
        paragraphs: [tx.requestReceived(title, host), ...(event.previousStart ? [tx.oldTimeStands] : [])],
        action: { label: tx.requested.change, href: manageUrl(b) },
      };
    case "declined": {
      const withdrawn = event.closedBy === "CUSTOMER";
      const heading = withdrawn ? tx.withdrawn : tx.declined;
      return {
        ...base,
        subject: `${heading.subject}: ${what}`,
        title: heading.title,
        paragraphs: [tx.requestClosed[event.closedBy](title, host), ...(event.previousStart ? [tx.oldTimeRemains] : [])],
        facts: [...base.facts, ...(withdrawn ? [] : reasonFact(event, tx))],
        action: event.previousStart ? undefined : bookAgain(tx.declined.again),
      };
    }
    case "created":
    case "rescheduled": {
      const moved = event.type === "rescheduled";
      const heading = moved ? tx.moved : tx.created;
      return {
        ...base,
        subject: `${heading.subject}: ${what}`,
        title: heading.title,
        paragraphs: [tx.confirmed(title, host, moved)],
        facts: [...base.facts, ...place(b, tx)],
        hints,
        action: link,
        calendar: ownCalendar(b, event, tx),
        note,
      };
    }
    case "restored":
      return { ...base, subject: `${tx.restored.subject}: ${what}`, title: tx.restored.title, paragraphs: [tx.takesPlace(title, host)], facts: [...base.facts, ...place(b, tx)], hints, action: link, note };
    case "handedOver":
      return { ...base, ...takenOver(b, event, tx, what), facts: [...base.facts, ...place(b, tx)], hints, action: link, calendar: event.newVideoLink ? ownCalendar(b, event, tx) : undefined, note };
    case "cancelled":
      return {
        ...base,
        subject: `${tx.cancelled.subject}: ${what}`,
        title: tx.cancelled.title,
        paragraphs: [event.by ? tx.cancelledByHost(title, host) : tx.cancelledByYou(title, host)],
        facts: [...base.facts, ...(event.by ? reasonFact(event, tx) : [])],
        action: bookAgain(tx.cancelled.again),
      };
    case "reminder":
      return {
        ...base,
        subject: `${tx.reminded.subject}: ${title} ${tx.offset(event.offsetMin)}`,
        title: `${title} ${tx.offset(event.offsetMin)}`,
        paragraphs: [tx.reminder(title, b.organization.name)],
        facts: [...base.facts, ...place(b, tx)],
        hints,
        action: b.meetingUrl ? { label: tx.joinVideo, href: b.meetingUrl } : link,
        links: b.meetingUrl && link ? [link] : [],
        note,
      };
  }
}

/** Kunde und Gäste erfahren dasselbe: Die Zeit bleibt, die Person ist eine andere. */
const takenOver = (b: MailBooking, { from, newVideoLink }: Extract<BookingEvent, { type: "handedOver" }>, tx: MailTexts, what: string) => ({
  subject: `${tx.handedOver.subject}: ${what}`,
  title: tx.handedOver.title,
  paragraphs: [
    tx.takenOver(b.eventType.title, hostName(b), from.name ?? from.email ?? b.organization.name),
    [newVideoLink && tx.newVideoLink, !b.groupId && tx.newInvitation].filter(Boolean).join(" "),
  ].filter(Boolean),
});

/** Gäste bekommen keinen Link zum Absagen, sonst könnte jeder Eingeladene den Termin für alle streichen. */
function forGuest(b: MailBooking, event: Exclude<BookingEvent, RequestEvent | { type: "followUp" }>, guest: MailBooking["attendees"][number], customer: { name: string }): MailContent {
  const tx = textsFor(b);
  const { title } = b.eventType;
  const host = hostName(b);
  const what = tx.at(title, formatDateTime(b.startTime, guest.timeZone, tx.locale));
  const base = {
    lang: langOf(voiceOf(b.language, b.organization.salutation)),
    greeting: tx.hello(guest.name === guest.email ? undefined : guest.name),
    // Was der Kunde als Grund angibt, ist nur für den Gastgeber gedacht
    facts: [...times(b, event, guest.timeZone, tx), ...(event.type !== "cancelled" ? place(b, tx) : event.by ? reasonFact(event, tx) : [])],
    hints: event.type === "cancelled" ? undefined : (b.eventType.customerNote ?? undefined),
  };
  switch (event.type) {
    case "created":
    case "rescheduled": {
      const moved = event.type === "rescheduled";
      return {
        ...base,
        subject: `${moved ? tx.moved.subject : tx.invited.subject}: ${what}`,
        title: moved ? tx.moved.title : tx.invited.title(title),
        paragraphs: [tx.guestInvited(customer.name, title, host, moved)],
        calendar: ownCalendar(b, event, tx, true),
        // Im Kalender verschoben gibt es keine neue Einladung
        note: uninvited(b, event) || (moved && event.inCalendar) ? tx.guestCannotChange(customer.name) : tx.guestCalendarNote(customer.name),
      };
    }
    case "restored":
      return { ...base, subject: `${tx.restored.subject}: ${what}`, title: tx.restored.title, paragraphs: [tx.takesPlace(title, host)], note: tx.guestCalendarNote(customer.name) };
    case "handedOver":
      return { ...base, ...takenOver(b, event, tx, what), calendar: event.newVideoLink ? ownCalendar(b, event, tx, true) : undefined, note: tx.guestCannotChange(customer.name) };
    case "cancelled":
      return { ...base, subject: `${tx.cancelled.subject}: ${what}`, title: tx.cancelled.title, paragraphs: [tx.guestCancelled(title, host)] };
    case "reminder":
      return {
        ...base,
        subject: `${tx.reminded.subject}: ${title} ${tx.offset(event.offsetMin)}`,
        title: `${title} ${tx.offset(event.offsetMin)}`,
        paragraphs: [tx.reminder(title, b.organization.name)],
        action: b.meetingUrl ? { label: tx.joinVideo, href: b.meetingUrl } : undefined,
        note: tx.guestCannotChange(customer.name),
      };
  }
}

/** Eine Mail über alle Termine statt einer pro Termin. `bookings` gehören demselben Kunden, der früheste zuerst. */
export function seriesMails(bookings: MailBooking[], event: SeriesEvent): AddressedMail[] {
  const [first] = bookings;
  const customer = first.attendees.find((a) => !a.isGuest) ?? first.attendees[0];
  if (!customer) return [];
  const mails: AddressedMail[] = [];
  for (const person of first.attendees) {
    if (!person.email) continue;
    const file = event.type === "created" ? calendarFile(bookings, { forGuest: person !== customer }) : undefined;
    mails.push({ to: person.email, replyTo: first.hosts[0]?.email ?? undefined, ...renderMail(seriesForCustomer(bookings.map(forReader), event, person, customer), first.organization), calendarFile: file });
  }
  for (const host of new Map(bookings.flatMap((b) => b.hosts).map((h) => [h.id, h])).values()) {
    // Einen Kurstermin kann auch eine Vertretung halten. Jeder erfährt nur von den eigenen.
    const own = bookings.filter((b) => b.hosts.some((h) => h.id === host.id));
    const wanted = host.notifyBookings || event.type === "created";
    if (host.email && wanted && event.by.userId !== host.id) mails.push({ to: host.email, replyTo: customer.email ?? undefined, ...renderMail(seriesForHost(own, event, host, customer), forTeam(first.organization)) });
  }
  return mails;
}

/** Für den Kunden und seine Gäste. Links zum Absagen bekommt nur er selbst. */
function seriesForCustomer(bookings: MailBooking[], event: SeriesEvent, person: MailBooking["attendees"][number], customer: { name: string }): MailContent {
  const [first] = bookings;
  const tx = textsFor(first);
  const { title, active, customerNote, changeNoticeMin } = first.eventType;
  const host = hostName(first);
  const forGuest = person !== customer;
  const over = event.type === "cancelled";
  const heading = tx.series[event.type];
  const text = over ? tx.series.cancelledText(title, host) : forGuest ? tx.guestInvitedToSeries(customer.name, bookings.length, title, host) : tx.seriesConfirmed(bookings.length, title, host);
  // Meistens hat jeder Termin eine eigene Videokonferenz. Ein fester Link oder ein Ort steht nur einmal da.
  const samePlace = bookings.every((b) => b.meetingUrl === first.meetingUrl);
  const links = (b: MailBooking) => {
    const { link } = change(b, person.timeZone, tx);
    return [...(link && !forGuest ? [link] : []), ...(b.meetingUrl && !samePlace ? [{ label: tx.facts.video, href: b.meetingUrl }] : [])];
  };
  return {
    lang: langOf(voiceOf(first.language, first.organization.salutation)),
    subject: `${heading.subject}: ${tx.series.from(title, bookings.length, formatDate(first.startTime, person.timeZone, tx.locale))}`,
    title: heading.title,
    greeting: tx.hello(person.name === person.email ? undefined : person.name),
    paragraphs: [text],
    dates: bookings.map((b) => ({ label: formatDateTime(b.startTime, person.timeZone, tx.locale), links: over ? [] : links(b) })),
    facts: over ? reasonFact(event, tx) : [{ label: tx.facts.duration, value: tx.minutes(minutesOf(first)) }, ...(samePlace ? place(first, tx) : [])],
    hints: over ? undefined : (customerNote ?? undefined),
    action: over && !forGuest && active ? { label: tx.cancelled.again, href: bookAgainUrl(first) } : undefined,
    note: over ? tx.seriesStillInCalendar : forGuest ? tx.guestCannotChange(customer.name) : tx.seriesNote(changeNoticeMin > 0 ? tx.before(changeNoticeMin) : undefined),
  };
}

function seriesForHost(bookings: MailBooking[], event: SeriesEvent, host: MailHost, customer: MailBooking["attendees"][number]): MailContent {
  const [first] = bookings;
  const { title } = first.eventType;
  const over = event.type === "cancelled";
  const count = bookings.length === 1 ? "einen Termin" : `${bookings.length} Termine`;
  const { person, wishes } = aboutCustomer(first, customer);
  return {
    subject: `${over ? "Abgesagt" : "Neue Termine"}: ${title} mit ${withCompany(customer)}, ${bookings.length} ${bookings.length === 1 ? "Termin" : "Termine"} ab ${formatDate(first.startTime, host.timeZone)}`,
    title: over ? "Eine Serie wurde abgesagt" : "Neue Termine für dich",
    greeting: HOST.hello(host.name ?? undefined),
    paragraphs: [over ? `${event.by.name} hat ${count} „${title}“ mit ${customer.name} abgesagt:` : `${event.by.name} hat ${count} „${title}“ mit ${customer.name} für dich eingetragen. Im Kalender stehen sie schon:`],
    dates: bookings.map((b) => ({ label: formatDateTime(b.startTime, host.timeZone), links: [inDashboard(b)] })),
    facts: [...person, ...(over ? reasonFact(event, HOST) : [{ label: HOST.facts.duration, value: HOST.minutes(minutesOf(first)) }, ...wishes])],
  };
}

/** Wo ein Termin im Dashboard steht */
const inDashboard = (b: MailBooking) => (b.groupId ? { label: "Alle Teilnehmer", href: groupUrl(b.groupId) } : { label: "Termin ansehen", href: appUrl() + bookingPath(b.id) });

/** Was Gastgeber über den Kunden erfahren: wer kommt und worum es geht */
function aboutCustomer(b: MailBooking, customer: MailBooking["attendees"][number]): { person: Facts; wishes: Facts } {
  const guests = b.attendees.filter((a) => a !== customer);
  return {
    person: [
      customer.email ? { label: "Kunde", value: `${customer.name} (${customer.email})`, href: `mailto:${customer.email}` } : { label: "Kunde", value: `${customer.name} (ohne E-Mail-Adresse)` },
      ...(customer.company ? [{ label: "Firma", value: customer.company }] : []),
      ...(customer.phone ? [{ label: "Telefon", value: customer.phone, href: phoneLink(customer.phone) }] : []),
      ...(b.language === "DE" ? [] : [{ label: "Sprache", value: LANGUAGES[b.language] }]),
      ...(guests.length ? [{ label: "Gäste", value: guests.map((g) => (g.name === g.email ? g.email : `${g.name} (${g.email})`)).join("\n") }] : []),
    ],
    wishes: [...(b.notes ? [{ label: "Anliegen", value: b.notes }] : []), ...answersBesides(customer.phone, readAnswers(b.intakeAnswers)).map((a) => ({ label: a.question, value: a.answer }))],
  };
}

/** Gastgeber lesen alles wie im Dashboard auf Deutsch und werden geduzt. */
function forHost(b: MailBooking, event: Exclude<BookingEvent, { type: "restored" | "followUp" }>, host: MailHost, customer: MailBooking["attendees"][number], { taken, only }: GroupMail): MailContent {
  const { title } = b.eventType;
  const when = formatDateTime(b.startTime, host.timeZone);
  const over = event.type === "cancelled" || event.type === "declined";
  /** Es geht um die ganze Gruppe, nicht um einen einzelnen Kunden */
  const everyone = only === "hosts";
  const { person, wishes } = aboutCustomer(b, customer);
  const facts = [
    ...times(b, event, host.timeZone, HOST),
    ...reasonFact(event, HOST),
    ...(everyone ? [] : person),
    ...(taken === undefined ? [] : [{ label: "Plätze", value: `${seatsText(b.eventType.seats, taken)} belegt` }]),
    // Zu einer Anfrage entsteht der Link erst mit der Zusage
    ...(over ? [] : [...place(b, HOST, isRequest(event) ? "" : "Es gibt noch keinen Link. Bitte schick ihn selbst."), ...(everyone ? [] : wishes)]),
  ];
  const action = inDashboard(b);
  const base = { greeting: HOST.hello(host.name ?? undefined), facts, action };
  const { name } = customer;
  const what = everyone ? title : `${title} mit ${withCompany(customer)}`;
  const appointment = everyone ? `den Gruppentermin „${title}“` : `den Termin „${title}“ mit ${name}`;
  switch (event.type) {
    case "requested":
    case "openRequest": {
      const open = event.type === "openRequest";
      return {
        ...base,
        subject: `${open ? "Noch offen" : "Anfrage"}: ${what} am ${when}`,
        title: open ? "Diese Anfrage wartet noch auf dich" : event.previousStart ? "Ein Termin soll verschoben werden" : "Neue Anfrage",
        paragraphs: [event.previousStart ? `${name} möchte den Termin „${title}“ verschieben.` : `${name} möchte „${title}“ buchen.`],
        action: { label: "Bestätigen oder ablehnen", href: requestUrl(b) },
        note: `Die Zeit ist für ${name} reserviert. Ohne Antwort verfällt die Anfrage am ${formatDateTime(requestDeadline(b), host.timeZone)}.`,
      };
    }
    case "declined": {
      const request = `die Anfrage von ${name} für „${title}“`;
      const [subject, text] = {
        HOST: ["Anfrage abgelehnt", event.by?.name ? `${event.by.name} hat ${request} abgelehnt.` : `${request} wurde abgelehnt.`],
        CUSTOMER: ["Anfrage zurückgezogen", `${name} hat die Anfrage für „${title}“ zurückgezogen.`],
        TIMEOUT: ["Anfrage verfallen", `${request} ist verfallen, weil niemand geantwortet hat. ${name} weiß Bescheid.`],
      }[event.closedBy];
      return { ...base, subject: `${subject}: ${what} am ${when}`, title: subject, paragraphs: [text] };
    }
    case "created":
      if (event.by) {
        const entry = b.groupId ? `${event.by.name} hat ${name} für „${title}“ eingetragen.` : `${event.by.name} hat „${title}“ mit ${name} für dich eingetragen.`;
        return { ...base, subject: `Neuer Termin: ${what} am ${when}`, title: "Neuer Termin für dich", paragraphs: [`${entry} Der Termin steht schon in deinem Kalender.`] };
      }
      return event.approvedBy
        ? { ...base, subject: `Bestätigt: ${what} am ${when}`, title: "Die Anfrage ist bestätigt", paragraphs: [`die Anfrage von ${name} ist bestätigt, der Termin steht im Kalender.`] }
        : { ...base, subject: `Neue Buchung: ${what} am ${when}`, title: "Neue Buchung", paragraphs: [`${name} hat „${title}“ gebucht.`] };
    case "rescheduled": {
      const alone = `der Termin „${title}“ mit ${name}`;
      const text = event.inCalendar
        ? everyone
          ? `der Gruppentermin „${title}“ wurde im Kalender verschoben. Die neue Zeit gilt, alle Teilnehmer wissen Bescheid.`
          : `${alone} wurde im Kalender verschoben. Die neue Zeit gilt, ${name} weiß Bescheid.`
        : event.by
          ? `${event.by.name} hat ${appointment} verschoben.${everyone ? " Alle Teilnehmer wissen Bescheid." : ""}`
          : `${alone} hat eine neue Zeit.`;
      return { ...base, subject: `Verschoben: ${what} auf ${when}`, title: "Ein Termin wurde verschoben", paragraphs: [text] };
    }
    case "handedOver":
      return {
        ...base,
        subject: `Übergeben: ${what} am ${when}`,
        title: "Du übernimmst einen Termin",
        paragraphs: [`${event.by.name} hat dir ${appointment} übergeben. Er steht jetzt in deinem Kalender.`],
        facts: [...facts, ...(event.note ? [{ label: `Nachricht von ${event.by.name}`, value: event.note }] : [])],
      };
    case "cancelled": {
      const by = event.by?.name;
      if (everyone) return { ...base, subject: `Abgesagt: ${what} am ${when}`, title: "Ein Termin wurde abgesagt", paragraphs: [`${by} hat ${appointment} abgesagt. Alle Teilnehmer wissen Bescheid.`] };
      if (!b.groupId) return { ...base, subject: `Abgesagt: ${what} am ${when}`, title: "Ein Termin wurde abgesagt", paragraphs: [`${by ?? name} hat den Termin „${title}“ abgesagt.`] };
      return {
        ...base,
        subject: `Abgesagt: ${what} am ${when}`,
        title: "Ein Platz ist wieder frei",
        paragraphs: [
          by ? `${by} hat den Platz von ${name} bei „${title}“ abgesagt.` : `${name} hat den Platz bei „${title}“ abgesagt.`,
          taken ? "Der Termin findet weiter statt." : "Damit kommt niemand mehr, und der Termin verschwindet gleich aus deinem Kalender.",
        ],
      };
    }
    case "reminder":
      return {
        ...base,
        subject: `${HOST.reminded.subject}: ${title} ${HOST.offset(event.offsetMin)}`,
        title: `${title} ${HOST.offset(event.offsetMin)}`,
        paragraphs: [HOST.reminder(title, b.organization.name)],
        action: b.meetingUrl ? { label: HOST.joinVideo, href: b.meetingUrl } : base.action,
        links: b.meetingUrl && b.groupId ? [base.action] : [],
      };
  }
}

/** Wer einen Termin abgegeben hat, ohne es selbst getan zu haben, soll nicht umsonst darauf warten. */
function forPreviousHost(b: MailBooking, { from, by }: Extract<BookingEvent, { type: "handedOver" }>, { name }: { name: string }): MailContent {
  const { title } = b.eventType;
  const [host] = b.hosts;
  const takenByThemselves = by.userId === host.id;
  const appointment = b.groupId ? `deinen Gruppentermin „${title}“` : `deinen Termin „${title}“ mit ${name}`;
  return {
    subject: `Übergeben: ${title}${b.groupId ? "" : ` mit ${name}`} am ${formatDateTime(b.startTime, from.timeZone)}`,
    title: "Ein Termin von dir ist übergeben",
    greeting: HOST.hello(from.name ?? undefined),
    paragraphs: [
      takenByThemselves ? `${by.name} übernimmt ${appointment}.` : `${by.name} hat ${appointment} an ${host.name ?? host.email} übergeben.`,
      "Aus deinem Kalender verschwindet er gleich von selbst.",
    ],
    facts: [{ label: HOST.facts.when, value: formatDateTime(b.startTime, from.timeZone) }, ...(b.groupId ? [] : [{ label: "Kunde", value: name }])],
    action: { label: "Alle Buchungen", href: `${appUrl()}/dashboard/bookings` },
  };
}
