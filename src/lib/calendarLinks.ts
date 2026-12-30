/** Termin in den eigenen Kalender eintragen: Links für Google und Outlook, Datei für alle anderen. */
import type { Language } from "@prisma/client";
import { appUrl } from "@/lib/appUrl";
import { appointmentSubject } from "@/lib/subject";
import { mailTexts } from "@/lib/texts/mail";
import { pageTexts } from "@/lib/texts/page";
import { voiceOf } from "@/lib/texts/voice";
import { inLanguage } from "@/lib/translation";

type BookedEntry = {
  id: string;
  groupId: string | null;
  manageToken: string;
  startTime: Date;
  endTime: Date;
  meetingUrl: string | null;
  calendarUid: string | null;
  language: Language;
  eventType: { title: string; locationValue: string | null; customerNote: string | null; translation?: unknown };
  enteredById?: string | null;
  organization: { name: string; companyName: string | null; salutation: string };
  attendees: { name: string; company: string | null; isGuest: boolean }[];
};
type Entry = { title: string; start: Date; end: Date; place: string; details: string; uid: string };

const voiceFor = (b: BookedEntry) => voiceOf(b.language, b.organization.salutation);

/** So viel von den Hinweisen passt in einen Link, ohne dass er für Google oder Outlook zu lang wird */
const HINTS_IN_LINK = 500;
const shortened = (text: string, max: number) => (text.length > max ? `${text.slice(0, max).trimEnd()}…` : text);

/** Mitgebrachte Gäste bekommen den geheimen Link zum Absagen nicht. */
type For = { forGuest?: boolean };

const entryOf = (b: BookedEntry, { maxHints = Infinity, forGuest = false }: For & { maxHints?: number } = {}): Entry => ({
  // Derselbe Betreff wie in der Einladung
  title: appointmentSubject(b),
  start: b.startTime,
  end: b.endTime,
  place: b.meetingUrl ?? b.eventType.locationValue ?? "",
  details: [shortened(inLanguage(b.eventType, b.language).customerNote ?? "", maxHints), forGuest ? "" : `${mailTexts(voiceFor(b)).change}: ${appUrl()}/booking/${b.manageToken}`].filter(Boolean).join("\n\n"),
  // Dieselbe Kennung wie in der Einladung, damit kein zweiter Termin entsteht. Bei Gruppen gibt es keine Einladung, dort
  // bleibt es bei der eigenen Kennung, auch wenn der ganze Termin umzieht.
  uid: (b.groupId ? null : b.calendarUid) ?? `${b.id}@${new URL(appUrl()).hostname}`,
});

export type CalendarLink = { label: string; href: string };

/** Für Mails: ohne die Datei, denn sie hängt dort an */
export function mailCalendarLinks(booking: BookedEntry, options: For = {}): CalendarLink[] {
  const entry = entryOf(booking, { ...options, maxHints: HINTS_IN_LINK });
  return [
    { label: "Google", href: googleLink(entry) },
    { label: "Outlook.com", href: outlookLink("live", entry) },
    { label: "Microsoft 365", href: outlookLink("office", entry) },
  ];
}

export const calendarLinks = (booking: BookedEntry): CalendarLink[] => [
  ...mailCalendarLinks(booking),
  { label: pageTexts(voiceFor(booking)).otherCalendars, href: `/api/bookings/${booking.manageToken}/termin.ics` },
];

/** Zeitpunkt in Weltzeit, z.B. "20270113T100000Z" */
const stamp = (date: Date) => date.toISOString().replace(/[-:]|\.\d{3}/g, "");

/** Outlook zeigt „+“ wörtlich an, deshalb stehen Leerzeichen als %20 in der Adresse. */
const link = (address: string, params: Record<string, string>) => `${address}?${String(new URLSearchParams(params)).replaceAll("+", "%20")}`;

function googleLink({ title, start, end, place, details }: Entry) {
  return link("https://calendar.google.com/calendar/render", {
    action: "TEMPLATE",
    text: title,
    dates: `${stamp(start)}/${stamp(end)}`,
    location: place,
    details,
  });
}

/** Private Konten liegen unter outlook.live.com, Firmenkonten unter outlook.office.com. */
function outlookLink(host: "live" | "office", { title, start, end, place, details }: Entry) {
  return link(`https://outlook.${host}.com/calendar/0/deeplink/compose`, {
    path: "/calendar/action/compose",
    rru: "addevent",
    subject: title,
    startdt: start.toISOString(),
    enddt: end.toISOString(),
    location: place,
    body: details,
  });
}

const escapeText = (text: string) => text.replace(/[\\;,]/g, "\\$&").replace(/\r?\n/g, "\\n");

/** Zeilen dürfen höchstens 75 Bytes lang sein, der Rest steht eingerückt in der nächsten. */
function fold(line: string) {
  const encoder = new TextEncoder();
  let out = "";
  let size = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (size + bytes > 75) {
      out += "\r\n ";
      size = 1;
    }
    out += char;
    size += bytes;
  }
  return out;
}

/** Kalenderdatei nach RFC 5545 für einen Termin oder gleich für mehrere */
export function calendarFile(bookings: BookedEntry | BookedEntry[], { now = new Date(), ...options }: For & { now?: Date } = {}) {
  const events = [bookings].flat().flatMap((booking) => eventLines(entryOf(booking, options), now));
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Kalenderbuchung//DE", "METHOD:PUBLISH", ...events, "END:VCALENDAR"];
  return `${lines.map(fold).join("\r\n")}\r\n`;
}

function eventLines({ title, start, end, place, details, uid }: Entry, now: Date) {
  return [
    "BEGIN:VEVENT",
    `UID:${escapeText(uid)}`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${escapeText(title)}`,
    ...(place ? [`LOCATION:${escapeText(place)}`] : []),
    `DESCRIPTION:${escapeText(details)}`,
    "END:VEVENT",
  ];
}
