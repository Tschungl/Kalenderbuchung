import { statusLabel } from "@/lib/bookingStatus";
import { PROVIDER_LABEL, type CalendarProvider } from "@/lib/calendarAccounts";
import { entriesOf, type Person } from "@/lib/customers";
import { db } from "@/lib/db";
import { readAnswers } from "@/lib/intake";
import { formatDateTime } from "@/lib/mail";
import type { TranscriptEntry } from "@/lib/negotiation/agent";
import { LANGUAGES } from "@/lib/texts/voice";

type Org = { id: string; name: string; privacyUrl: string | null; retentionMonths: number | null };

/** Zeilen „Bezeichnung: Wert“, leere fallen weg. Mehrzeilige Werte bleiben eingerückt. */
const facts = (values: [label: string, value: string | null | undefined][], indent = "") =>
  values.flatMap(([label, value]) => (value ? [`${indent}${label}: ${value.replace(/\r?\n/g, `\n${indent}  `)}`] : []));

const section = (title: string, lines: string[]) => (lines.length ? [title.toUpperCase(), "", ...lines, ""] : []);

/**
 * Auskunft über alles, was zu einer Person gespeichert ist (Art. 15 DSGVO), als Text zum Weiterschicken.
 * War die Person nur eingeladen, fehlen die Angaben der Person, die gebucht hat: Das sind nicht ihre Daten.
 */
export async function customerReport(org: Org, person: Person, timeZone: string, now = new Date()): Promise<string> {
  const { email } = person;
  const [found, negotiations, webhooks] = await Promise.all([
    db.attendee.findMany({
      where: { ...entriesOf(person), booking: { organizationId: org.id } },
      include: {
        booking: { include: { attendees: true, eventType: { select: { title: true } }, host: { select: { name: true, email: true } }, enteredBy: { select: { name: true, email: true } } } },
      },
      orderBy: { booking: { startTime: "asc" } },
    }),
    email
      ? db.negotiation.findMany({
          where: { organizationId: org.id, customerEmail: email },
          select: { createdAt: true, transcript: true, eventType: { select: { title: true } } },
          orderBy: { createdAt: "asc" },
        })
      : [],
    db.webhook.findMany({ where: { organizationId: org.id, active: true }, select: { url: true } }),
  ]);
  const at = (date: Date) => formatDateTime(date, timeZone);
  const entries = found.map(({ booking, ...own }) => ({ booking, own }));

  const appointments = entries.flatMap(({ booking: b, own }, i) => {
    const booker = b.attendees.find((a) => !a.isGuest);
    const others = b.attendees.filter((a) => a.isGuest).map((a) => (a.name === a.email ? a.email : `${a.name} <${a.email}>`));
    return [
      `${i + 1}. ${b.eventType.title} am ${at(b.startTime)}`,
      ...facts(
        [
          ["Dauer", `${Math.round((b.endTime.getTime() - b.startTime.getTime()) / 60_000)} Minuten`],
          ["Status", b.status === "CANCELLED" ? "abgesagt oder verschoben" : statusLabel(b)],
          ["Gebucht am", at(b.createdAt)],
          ["Eingetragen von", b.enteredBy && (b.enteredBy.name ?? b.enteredBy.email)],
          ["Gastgeber", b.host.name ?? b.host.email],
          ...(own.isGuest
            ? ([["Eingeladen von", booker?.name]] satisfies [string, string | undefined][])
            : ([
                ["Weitere Teilnehmer", others.join(", ")],
                ["Nachricht", b.notes],
                ...readAnswers(b.intakeAnswers).map((a): [string, string] => [a.question.replace(/:$/, ""), a.answer]),
                ["Nachricht nach dem Termin", b.followUpSentAt ? `verschickt am ${at(b.followUpSentAt)}` : b.followUpAllowed ? "erlaubt" : null],
                ["Abgesagt am", b.cancelledAt && at(b.cancelledAt)],
                ["Grund der Absage", b.cancelReason],
              ] satisfies [string, string | null][])),
        ],
        "   ",
      ),
      "",
    ];
  });

  const chats = negotiations.flatMap((n, i) => [
    `${i + 1}. ${n.eventType.title}, begonnen am ${at(n.createdAt)}`,
    ...facts((n.transcript as unknown as TranscriptEntry[]).map((e) => [e.role === "customer" ? "Kunde" : e.role === "assistant" ? "KI-Assistent" : "Hinweis", e.text]), "   "),
    "",
  ]);

  const calendars = new Set(entries.filter((e) => e.booking.googleEventId).map((e) => PROVIDER_LABEL[e.booking.calendarProvider as CalendarProvider]));
  const all = (value: (entry: (typeof entries)[number]) => string | null) => [...new Set(entries.map(value))].filter(Boolean).join(", ");
  const names = [...new Set(entries.map((e) => e.own.name))].filter((name) => name !== email);
  return [
    `Gespeicherte Daten zu ${email ?? person.name}`,
    `${org.name}, Stand ${at(now)}`,
    "",
    ...section("Person", facts([["Name", names.join(", ")], ["E-Mail", email], ["Firma", all((e) => e.own.company)], ["Telefon", all((e) => e.own.phone)], ["Zeitzone", all((e) => e.own.timeZone)], ["Sprache", all((e) => LANGUAGES[e.booking.language])]])),
    ...section("Termine", appointments.slice(0, -1)),
    ...section("Gespräche mit dem KI-Assistenten", chats.slice(0, -1)),
    ...section(
      "Weitergegeben an",
      facts([
        ["Kalender der Gastgeber", [...calendars].filter(Boolean).join(", ")],
        ["Videokonferenz", entries.some((e) => e.booking.zoomMeetingId) ? "Zoom" : null],
        ["KI-Assistent", negotiations.length ? "Anthropic" : null],
        ["Eigene Systeme der Firma", [...new Set(webhooks.map((w) => new URL(w.url).hostname))].join(", ")],
      ]),
    ),
    ...section("Speicherdauer", [org.retentionMonths ? `Diese Angaben werden ${org.retentionMonths} Monate nach dem Termin gelöscht.` : "Eine feste Frist ist nicht eingestellt."]),
    ...(org.privacyUrl ? [`Datenschutzerklärung: ${org.privacyUrl}`] : []),
  ].join("\n");
}
