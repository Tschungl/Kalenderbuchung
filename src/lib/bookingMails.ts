import { appUrl, bookingPageUrl } from "@/lib/appUrl";
import { changeDeadline } from "@/lib/deadline";
import { readAnswers } from "@/lib/intake";
import { formatDateTime } from "@/lib/mail";
import { renderMail, type Mail, type MailBrand, type MailContent } from "@/lib/mailLayout";
import { t } from "@/lib/salutation";

/** Alles, was in Mails zu einer Buchung vorkommt */
export type MailBooking = {
  manageToken: string;
  startTime: Date;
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

export type BookingEvent =
  | { type: "created" }
  | { type: "rescheduled"; previousStart: Date }
  /** `by` fehlt, wenn der Kunde selbst abgesagt hat */
  | { type: "cancelled"; by?: { userId?: string; name: string }; reason?: string }
  | { type: "reminder"; offsetMin: number };

export function describeOffset(min: number) {
  if (min % 1440 === 0) return min === 1440 ? "morgen" : `in ${min / 1440} Tagen`;
  if (min % 60 === 0) return min === 60 ? "in einer Stunde" : `in ${min / 60} Stunden`;
  return `in ${min} Minuten`;
}

/** Mails zu einem Ereignis an Kunde, mitgebuchte Gäste und Gastgeber. */
export function bookingMails(b: MailBooking, event: BookingEvent): (Mail & { to: string })[] {
  const customer = b.attendees.find((a) => !a.isGuest) ?? b.attendees[0];
  if (!customer) return [];
  const mails = b.attendees.map((a) => ({ to: a.email, ...renderMail(a === customer ? forCustomer(b, event, customer) : forGuest(b, event, a, customer), b.organization) }));
  for (const host of b.hosts) {
    // Wer selbst abgesagt hat, braucht darüber keine Mail. Erinnerungen stellt die Organisation ein.
    const own = event.type === "cancelled" && event.by?.userId === host.id;
    if (!host.email || own || (!host.notifyBookings && event.type !== "reminder")) continue;
    mails.push({ to: host.email, ...renderMail(forHost(b, event, host, customer), b.organization) });
  }
  return mails;
}

const hostName = (b: MailBooking) => b.hosts[0]?.name ?? b.organization.name;
const manageUrl = (b: MailBooking) => `${appUrl()}/booking/${b.manageToken}`;

function place(b: MailBooking): NonNullable<MailContent["facts"]> {
  if (b.meetingUrl) return [{ label: "Video", value: b.meetingUrl, href: b.meetingUrl }];
  return b.eventType.locationValue ? [{ label: "Ort", value: b.eventType.locationValue }] : [];
}

function times(b: MailBooking, event: BookingEvent, timeZone: string): NonNullable<MailContent["facts"]> {
  return [
    { label: "Wann", value: formatDateTime(b.startTime, timeZone) },
    ...(event.type === "rescheduled" ? [{ label: "Bisher", value: formatDateTime(event.previousStart, timeZone) }] : []),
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

const reasonFact = (event: BookingEvent) => (event.type === "cancelled" && event.reason ? [{ label: "Grund", value: event.reason }] : []);

function forCustomer(b: MailBooking, event: BookingEvent, { name, timeZone }: MailBooking["attendees"][number]): MailContent {
  const tx = t(b.organization.salutation);
  const { title } = b.eventType;
  const when = formatDateTime(b.startTime, timeZone);
  const greeting = tx.hello(name);
  const { link, note } = change(b, timeZone);
  switch (event.type) {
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
        action: b.eventType.active ? { label: "Neuen Termin buchen", href: bookingPageUrl(b.organization, b.eventType.slug) } : undefined,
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
function forGuest(b: MailBooking, event: BookingEvent, guest: MailBooking["attendees"][number], customer: { name: string }): MailContent {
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
  const facts = [
    ...times(b, event, host.timeZone),
    ...reasonFact(event),
    { label: "Kunde", value: `${customer.name} (${customer.email})`, href: `mailto:${customer.email}` },
    ...(guests.length ? [{ label: "Gäste", value: guests.map((g) => (g.name === g.email ? g.email : `${g.name} (${g.email})`)).join("\n") }] : []),
    ...(event.type === "cancelled"
      ? []
      : [...place(b), ...(b.notes ? [{ label: "Anliegen", value: b.notes }] : []), ...readAnswers(b.intakeAnswers).map((a) => ({ label: a.question, value: a.answer }))]),
  ];
  const base = { greeting: t("DU").hello(host.name ?? undefined), facts, action: { label: "Alle Buchungen", href: `${appUrl()}/dashboard/bookings` } };
  switch (event.type) {
    case "created":
      return { ...base, subject: `Neue Buchung: ${title} mit ${customer.name} am ${when}`, title: "Neue Buchung", paragraphs: [`${customer.name} hat "${title}" gebucht.`] };
    case "rescheduled":
      return { ...base, subject: `Verschoben: ${title} mit ${customer.name} auf ${when}`, title: "Ein Termin wurde verschoben", paragraphs: [`der Termin "${title}" mit ${customer.name} hat eine neue Zeit.`] };
    case "cancelled":
      return { ...base, subject: `Abgesagt: ${title} mit ${customer.name} am ${when}`, title: "Ein Termin wurde abgesagt", paragraphs: [`${event.by?.name ?? customer.name} hat den Termin "${title}" abgesagt.`] };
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
