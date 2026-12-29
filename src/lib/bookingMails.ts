import type { ClosedBy } from "@prisma/client";
import { appUrl, bookingPageUrl } from "@/lib/appUrl";
import { changeDeadline, requestDeadline } from "@/lib/deadline";
import { readAnswers } from "@/lib/intake";
import { formatDateTime } from "@/lib/mail";
import { renderMail, type Mail, type MailBrand, type MailContent } from "@/lib/mailLayout";
import { t } from "@/lib/salutation";

/** Alles, was in Mails zu einer Buchung vorkommt */
export type MailBooking = {
  manageToken: string;
  /** Link für Gastgeber, um eine Anfrage zu beantworten */
  approvalToken: string | null;
  startTime: Date;
  createdAt: Date;
  meetingUrl: string | null;
  /** Nachricht des Kunden */
  notes: string | null;
  /** Antworten auf die Fragen des Gastgebers */
  intakeAnswers: unknown;
  eventType: { title: string; slug: string; active: boolean; locationValue: string | null; changeNoticeMin: number };
  organization: MailBrand & { slug: string; salutation: string; customDomain: string | null; domainVerifiedAt: Date | null };
  /** Der erste ist der Hauptgastgeber */
  hosts: MailHost[];
  attendees: { name: string; email: string; timeZone: string; isGuest: boolean }[];
};
export type MailHost = { id: string; name: string | null; email: string | null; timeZone: string; notifyBookings: boolean };

/** Wer aus dem Team etwas entschieden hat */
type By = { userId?: string; name?: string };

export type BookingEvent =
  /** Anfrage, die ein Gastgeber noch bestätigen muss. Mit `previousStart` soll sie einen festen Termin verschieben. */
  | { type: "requested"; previousStart?: Date }
  /** Die Anfrage ist noch offen */
  | { type: "openRequest"; previousStart?: Date }
  /** Aus der Anfrage wurde nichts */
  | { type: "declined"; closedBy: ClosedBy; by?: By; reason?: string; previousStart?: Date }
  /** `approvedBy` ist gesetzt, wenn der Termin aus einer Anfrage entstanden ist */
  | { type: "created"; approvedBy?: By }
  | { type: "rescheduled"; previousStart: Date; approvedBy?: By }
  /** `by` fehlt, wenn der Kunde selbst abgesagt hat */
  | { type: "cancelled"; by?: By; reason?: string }
  | { type: "reminder"; offsetMin: number };

type RequestEvent = Extract<BookingEvent, { type: "requested" | "openRequest" | "declined" }>;
/** Noch steht nichts fest: Das geht nur die Person an, die angefragt hat, und die Gastgeber. */
const isRequest = (event: BookingEvent): event is RequestEvent => event.type === "requested" || event.type === "openRequest" || event.type === "declined";

/** Wer etwas selbst getan hat, braucht darüber keine Mail */
const doneBy = (event: BookingEvent) => ("approvedBy" in event ? event.approvedBy : "by" in event ? event.by : undefined)?.userId;

export function describeOffset(min: number) {
  if (min % 1440 === 0) return min === 1440 ? "morgen" : `in ${min / 1440} Tagen`;
  if (min % 60 === 0) return min === 60 ? "in einer Stunde" : `in ${min / 60} Stunden`;
  return `in ${min} Minuten`;
}

/** Mails zu einem Ereignis an Kunde, mitgebuchte Gäste und Gastgeber. */
export function bookingMails(b: MailBooking, event: BookingEvent): (Mail & { to: string })[] {
  const customer = b.attendees.find((a) => !a.isGuest) ?? b.attendees[0];
  if (!customer) return [];
  const mails: (Mail & { to: string })[] = [];
  if (event.type !== "openRequest") mails.push({ to: customer.email, ...renderMail(forCustomer(b, event, customer), b.organization) });
  if (!isRequest(event)) {
    for (const guest of b.attendees.filter((a) => a !== customer)) mails.push({ to: guest.email, ...renderMail(forGuest(b, event, guest, customer), b.organization) });
  }
  for (const host of b.hosts) {
    // Erinnerungen stellt die Organisation ein, und auf eine Anfrage muss jemand antworten. Beides geht immer raus.
    const wanted = host.notifyBookings || event.type === "reminder" || isRequest(event);
    if (!host.email || !wanted || doneBy(event) === host.id) continue;
    mails.push({ to: host.email, ...renderMail(forHost(b, event, host, customer), b.organization) });
  }
  return mails;
}

const hostName = (b: MailBooking) => b.hosts[0]?.name ?? b.organization.name;
const manageUrl = (b: MailBooking) => `${appUrl()}/booking/${b.manageToken}`;
const requestUrl = (b: MailBooking) => `${appUrl()}/booking/anfrage/${b.approvalToken}`;

function place(b: MailBooking): NonNullable<MailContent["facts"]> {
  if (b.meetingUrl) return [{ label: "Video", value: b.meetingUrl, href: b.meetingUrl }];
  return b.eventType.locationValue ? [{ label: "Ort", value: b.eventType.locationValue }] : [];
}

function times(b: MailBooking, event: BookingEvent, timeZone: string): NonNullable<MailContent["facts"]> {
  const previous = "previousStart" in event ? event.previousStart : undefined;
  return [
    { label: "Wann", value: formatDateTime(b.startTime, timeZone) },
    ...(previous ? [{ label: event.type === "rescheduled" ? "Bisher" : "Bisheriger Termin", value: formatDateTime(previous, timeZone) }] : []),
  ];
}

/** Link zum Verschieben und Absagen. Nach Ablauf der Frist fällt er weg. */
function change(b: MailBooking, timeZone: string) {
  const deadline = changeDeadline(b);
  if (deadline <= new Date()) return {};
  return {
    link: { label: "Verschieben oder absagen", href: manageUrl(b) },
    note: b.eventType.changeNoticeMin > 0 ? `Verschieben oder absagen ist bis ${formatDateTime(deadline, timeZone)} möglich.` : undefined,
  };
}

const reasonFact = (event: BookingEvent) => ("reason" in event && event.reason ? [{ label: "Grund", value: event.reason }] : []);

function forCustomer(b: MailBooking, event: Exclude<BookingEvent, { type: "openRequest" }>, { name, timeZone }: MailBooking["attendees"][number]): MailContent {
  const tx = t(b.organization.salutation);
  const { title } = b.eventType;
  const when = formatDateTime(b.startTime, timeZone);
  const greeting = tx.hello(name);
  const { link, note } = change(b, timeZone);
  const bookAgain = (label: string) => (b.eventType.active ? { label, href: bookingPageUrl(b.organization, b.eventType.slug) } : undefined);
  switch (event.type) {
    case "requested":
      return {
        subject: `Anfrage erhalten: ${title} am ${when}`,
        title: event.previousStart ? "Neue Zeit angefragt" : "Die Anfrage ist da",
        greeting,
        paragraphs: [tx.requestReceived(title, hostName(b)), ...(event.previousStart ? [tx.oldTimeStands] : [])],
        facts: times(b, event, timeZone),
        action: { label: "Anfrage ändern oder zurückziehen", href: manageUrl(b) },
      };
    case "declined": {
      const text = { HOST: tx.requestDeclined, CUSTOMER: tx.requestWithdrawn, TIMEOUT: tx.requestExpired }[event.closedBy];
      const withdrawn = event.closedBy === "CUSTOMER";
      return {
        subject: `${withdrawn ? "Anfrage zurückgezogen" : "Leider nicht möglich"}: ${title} am ${when}`,
        title: withdrawn ? "Die Anfrage ist zurückgezogen" : "Der Termin kommt leider nicht zustande",
        greeting,
        paragraphs: [text(title, hostName(b)), ...(event.previousStart ? [tx.oldTimeRemains] : [])],
        facts: [...times(b, event, timeZone), ...(withdrawn ? [] : reasonFact(event))],
        action: event.previousStart ? undefined : bookAgain("Andere Zeit wählen"),
      };
    }
    case "created":
    case "rescheduled": {
      const moved = event.type === "rescheduled";
      return {
        subject: `${moved ? "Verschoben" : "Bestätigt"}: ${title} am ${when}`,
        title: moved ? "Der Termin ist verschoben" : "Der Termin steht",
        greeting,
        paragraphs: [tx.confirmed(title, hostName(b), moved)],
        facts: [...times(b, event, timeZone), ...place(b)],
        action: link,
        note,
      };
    }
    case "cancelled":
      return {
        subject: `Abgesagt: ${title} am ${when}`,
        title: "Der Termin ist abgesagt",
        greeting,
        paragraphs: [event.by ? tx.cancelledByHost(title, hostName(b)) : tx.cancelledByYou(title, hostName(b))],
        facts: [...times(b, event, timeZone), ...(event.by ? reasonFact(event) : [])],
        action: bookAgain("Neuen Termin buchen"),
      };
    case "reminder":
      return {
        subject: `Erinnerung: ${title} ${describeOffset(event.offsetMin)}`,
        title: `${title} ${describeOffset(event.offsetMin)}`,
        greeting,
        paragraphs: [tx.reminder(title, b.organization.name)],
        facts: [...times(b, event, timeZone), ...place(b)],
        action: b.meetingUrl ? { label: "An der Videokonferenz teilnehmen", href: b.meetingUrl } : link,
        links: b.meetingUrl && link ? [link] : [],
        note,
      };
  }
}

/** Gäste bekommen keinen Link zum Absagen, sonst könnte jeder Eingeladene den Termin für alle streichen. */
function forGuest(b: MailBooking, event: Exclude<BookingEvent, RequestEvent>, guest: MailBooking["attendees"][number], customer: { name: string }): MailContent {
  const tx = t(b.organization.salutation);
  const { title } = b.eventType;
  const when = formatDateTime(b.startTime, guest.timeZone);
  const base = {
    greeting: tx.hello(guest.name === guest.email ? undefined : guest.name),
    facts: [...times(b, event, guest.timeZone), ...(event.type === "cancelled" ? reasonFact(event) : place(b))],
  };
  switch (event.type) {
    case "created":
    case "rescheduled": {
      const moved = event.type === "rescheduled";
      return {
        ...base,
        subject: `${moved ? "Verschoben" : "Einladung"}: ${title} am ${when}`,
        title: moved ? "Der Termin ist verschoben" : `Einladung zu „${title}“`,
        paragraphs: [tx.guestInvited(customer.name, title, hostName(b), moved)],
        note: tx.guestCalendarNote(customer.name),
      };
    }
    case "cancelled":
      return {
        ...base,
        subject: `Abgesagt: ${title} am ${when}`,
        title: "Der Termin ist abgesagt",
        paragraphs: [tx.guestCancelled(title, hostName(b))],
      };
    case "reminder":
      return {
        ...base,
        subject: `Erinnerung: ${title} ${describeOffset(event.offsetMin)}`,
        title: `${title} ${describeOffset(event.offsetMin)}`,
        paragraphs: [tx.reminder(title, b.organization.name)],
        action: b.meetingUrl ? { label: "An der Videokonferenz teilnehmen", href: b.meetingUrl } : undefined,
        note: tx.guestCannotChange(customer.name),
      };
  }
}

/** Gastgeber werden wie im Dashboard geduzt. */
function forHost(b: MailBooking, event: BookingEvent, host: MailHost, customer: MailBooking["attendees"][number]): MailContent {
  const { title } = b.eventType;
  const when = formatDateTime(b.startTime, host.timeZone);
  const guests = b.attendees.filter((a) => a !== customer);
  const over = event.type === "cancelled" || event.type === "declined";
  const facts = [
    ...times(b, event, host.timeZone),
    ...reasonFact(event),
    { label: "Kunde", value: `${customer.name} (${customer.email})`, href: `mailto:${customer.email}` },
    ...(guests.length ? [{ label: "Gäste", value: guests.map((g) => (g.name === g.email ? g.email : `${g.name} (${g.email})`)).join("\n") }] : []),
    ...(over
      ? []
      : [...place(b), ...(b.notes ? [{ label: "Anliegen", value: b.notes }] : []), ...readAnswers(b.intakeAnswers).map((a) => ({ label: a.question, value: a.answer }))]),
  ];
  const base = { greeting: t("DU").hello(host.name ?? undefined), facts, action: { label: "Alle Buchungen", href: `${appUrl()}/dashboard/bookings` } };
  const { name } = customer;
  switch (event.type) {
    case "requested":
    case "openRequest": {
      const open = event.type === "openRequest";
      return {
        ...base,
        subject: `${open ? "Noch offen" : "Anfrage"}: ${title} mit ${name} am ${when}`,
        title: open ? "Diese Anfrage wartet noch auf dich" : event.previousStart ? "Ein Termin soll verschoben werden" : "Neue Anfrage",
        paragraphs: [event.previousStart ? `${name} möchte den Termin "${title}" verschieben.` : `${name} möchte "${title}" buchen.`],
        action: { label: "Bestätigen oder ablehnen", href: requestUrl(b) },
        note: `Die Zeit ist für ${name} reserviert. Ohne Antwort verfällt die Anfrage am ${formatDateTime(requestDeadline(b), host.timeZone)}.`,
      };
    }
    case "declined": {
      const what = `die Anfrage von ${name} für "${title}"`;
      const [subject, text] = {
        HOST: ["Anfrage abgelehnt", event.by?.name ? `${event.by.name} hat ${what} abgelehnt.` : `${what} wurde abgelehnt.`],
        CUSTOMER: ["Anfrage zurückgezogen", `${name} hat die Anfrage für "${title}" zurückgezogen.`],
        TIMEOUT: ["Anfrage verfallen", `${what} ist verfallen, weil niemand geantwortet hat. ${name} weiß Bescheid.`],
      }[event.closedBy];
      return { ...base, subject: `${subject}: ${title} mit ${name} am ${when}`, title: subject, paragraphs: [text] };
    }
    case "created":
      return event.approvedBy
        ? { ...base, subject: `Bestätigt: ${title} mit ${name} am ${when}`, title: "Die Anfrage ist bestätigt", paragraphs: [`die Anfrage von ${name} ist bestätigt, der Termin steht im Kalender.`] }
        : { ...base, subject: `Neue Buchung: ${title} mit ${name} am ${when}`, title: "Neue Buchung", paragraphs: [`${name} hat "${title}" gebucht.`] };
    case "rescheduled":
      return { ...base, subject: `Verschoben: ${title} mit ${name} auf ${when}`, title: "Ein Termin wurde verschoben", paragraphs: [`der Termin "${title}" mit ${name} hat eine neue Zeit.`] };
    case "cancelled":
      return { ...base, subject: `Abgesagt: ${title} mit ${name} am ${when}`, title: "Ein Termin wurde abgesagt", paragraphs: [`${event.by?.name ?? name} hat den Termin "${title}" abgesagt.`] };
    case "reminder":
      return {
        ...base,
        subject: `Erinnerung: ${title} ${describeOffset(event.offsetMin)}`,
        title: `${title} ${describeOffset(event.offsetMin)}`,
        paragraphs: [t("DU").reminder(title, b.organization.name)],
        action: b.meetingUrl ? { label: "An der Videokonferenz teilnehmen", href: b.meetingUrl } : base.action,
      };
  }
}
