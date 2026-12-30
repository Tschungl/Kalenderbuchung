import { statusLabel } from "@/lib/bookingStatus";
import { PROVIDER_LABEL, type CalendarProvider } from "@/lib/calendarAccounts";
import { entriesOf, type Person } from "@/lib/customers";
import { db } from "@/lib/db";
import { readAnswers } from "@/lib/intake";
import { formatDateTime } from "@/lib/mail";
import type { TranscriptEntry } from "@/lib/negotiation/agent";
import type { T } from "@/lib/texts/team";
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
export async function customerReport(org: Org, person: Person, timeZone: string, t: T, now = new Date()): Promise<string> {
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
  const at = (date: Date) => formatDateTime(date, timeZone, t.locale);
  const entries = found.map(({ booking, ...own }) => ({ booking, own }));

  const appointments = entries.flatMap(({ booking: b, own }, i) => {
    const booker = b.attendees.find((a) => !a.isGuest);
    const others = b.attendees.filter((a) => a.isGuest).map((a) => (a.name === a.email ? a.email : `${a.name} <${a.email}>`));
    return [
      t(`${i + 1}. ${b.eventType.title} am ${at(b.startTime)}`, `${i + 1}. ${b.eventType.title} on ${at(b.startTime)}`),
      ...facts(
        [
          [t("Dauer", "Duration"), `${Math.round((b.endTime.getTime() - b.startTime.getTime()) / 60_000)} ${t("Minuten", "minutes")}`],
          [t("Status", "Status"), b.status === "CANCELLED" ? t("abgesagt oder verschoben", "cancelled or rescheduled") : t(statusLabel(b))],
          [t("Gebucht am", "Booked on"), at(b.createdAt)],
          [t("Eingetragen von", "Added by"), b.enteredBy && (b.enteredBy.name ?? b.enteredBy.email)],
          [t("Gastgeber", "Host"), b.host.name ?? b.host.email],
          ...(own.isGuest
            ? ([[t("Eingeladen von", "Invited by"), booker?.name]] satisfies [string, string | undefined][])
            : ([
                [t("Weitere Teilnehmer", "Other participants"), others.join(", ")],
                [t("Nachricht", "Message"), b.notes],
                ...readAnswers(b.intakeAnswers).map((a): [string, string] => [a.question.replace(/:$/, ""), a.answer]),
                [t("Nachricht nach dem Termin", "Message after the appointment"), b.followUpSentAt ? t(`verschickt am ${at(b.followUpSentAt)}`, `sent on ${at(b.followUpSentAt)}`) : b.followUpAllowed ? t("erlaubt", "allowed") : null],
                [t("Abgesagt am", "Cancelled on"), b.cancelledAt && at(b.cancelledAt)],
                [t("Grund der Absage", "Reason for cancellation"), b.cancelReason],
              ] satisfies [string, string | null][])),
        ],
        "   ",
      ),
      "",
    ];
  });

  const chats = negotiations.flatMap((n, i) => [
    t(`${i + 1}. ${n.eventType.title}, begonnen am ${at(n.createdAt)}`, `${i + 1}. ${n.eventType.title}, started on ${at(n.createdAt)}`),
    ...facts((n.transcript as unknown as TranscriptEntry[]).map((e) => [e.role === "customer" ? t("Kunde", "Customer") : e.role === "assistant" ? t("KI-Assistent", "AI assistant") : t("Hinweis", "Note"), e.text]), "   "),
    "",
  ]);

  const calendars = new Set(entries.filter((e) => e.booking.googleEventId).map((e) => t(PROVIDER_LABEL[e.booking.calendarProvider as CalendarProvider])));
  const all = (value: (entry: (typeof entries)[number]) => string | null) => [...new Set(entries.map(value))].filter(Boolean).join(", ");
  const names = [...new Set(entries.map((e) => e.own.name))].filter((name) => name !== email);
  return [
    t(`Gespeicherte Daten zu ${email ?? person.name}`, `Data stored about ${email ?? person.name}`),
    `${org.name}, ${t("Stand", "as of")} ${at(now)}`,
    "",
    ...section(t("Person", "Person"), facts([[t("Name", "Name"), names.join(", ")], [t("E-Mail", "Email"), email], [t("Firma", "Company"), all((e) => e.own.company)], [t("Telefon", "Phone"), all((e) => e.own.phone)], [t("Zeitzone", "Time zone"), all((e) => e.own.timeZone)], [t("Sprache", "Language"), all((e) => t(LANGUAGES[e.booking.language]))]])),
    ...section(t("Termine", "Appointments"), appointments.slice(0, -1)),
    ...section(t("Gespräche mit dem KI-Assistenten", "Conversations with the AI assistant"), chats.slice(0, -1)),
    ...section(
      t("Weitergegeben an", "Shared with"),
      facts([
        [t("Kalender der Gastgeber", "Hosts’ calendars"), [...calendars].filter(Boolean).join(", ")],
        [t("Videokonferenz", "Video calls"), entries.some((e) => e.booking.zoomMeetingId) ? "Zoom" : null],
        [t("KI-Assistent", "AI assistant"), negotiations.length ? "Anthropic" : null],
        [t("Eigene Systeme der Firma", "The company’s own systems"), [...new Set(webhooks.map((w) => new URL(w.url).hostname))].join(", ")],
      ]),
    ),
    ...section(t("Speicherdauer", "Retention period"), [org.retentionMonths ? t(`Diese Angaben werden ${org.retentionMonths} Monate nach dem Termin gelöscht.`, `These details are deleted ${org.retentionMonths} months after the appointment.`) : t("Eine feste Frist ist nicht eingestellt.", "No fixed period has been set.")]),
    ...(org.privacyUrl ? [t(`Datenschutzerklärung: ${org.privacyUrl}`, `Privacy policy: ${org.privacyUrl}`)] : []),
  ].join("\n");
}
