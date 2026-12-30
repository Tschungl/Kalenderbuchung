import { createHmac, randomBytes, randomUUID } from "crypto";
import type { ClosedBy, Language } from "@prisma/client";
import { db } from "@/lib/db";
import { decryptSecret, encryptSecret } from "@/lib/security/crypto";
import { postToCustomer } from "@/lib/security/outbound";
import { both, type Both } from "@/lib/texts/team";
import { langTag } from "@/lib/texts/voice";

export const WEBHOOK_EVENTS = [
  "booking.requested",
  "booking.created",
  "booking.declined",
  "booking.cancelled",
  "booking.rescheduled",
  "booking.reassigned",
  "booking.no_show",
  "negotiation.approval_requested",
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

export const WEBHOOK_EVENT_LABEL: Record<WebhookEvent, Both> = {
  "booking.requested": both("Termin angefragt", "Appointment requested"),
  "booking.created": both("Termin gebucht", "Appointment booked"),
  "booking.declined": both("Anfrage abgelehnt oder verfallen", "Request declined or expired"),
  "booking.cancelled": both("Termin abgesagt", "Appointment cancelled"),
  "booking.rescheduled": both("Termin verschoben", "Appointment rescheduled"),
  "booking.reassigned": both("Termin im Team übergeben", "Appointment handed over within the team"),
  "booking.no_show": both("Kunde nicht erschienen", "Customer did not show up"),
  "negotiation.approval_requested": both("Freigabe für Ausnahmezeit angefragt", "Approval for exceptional time requested"),
};

/** Neues Geheimnis, schon verschlüsselt für die Datenbank */
export function newWebhookSecret() {
  return encryptSecret(`whsec_${randomBytes(24).toString("hex")}`);
}

/** Signatur-Header: "t=<unix>,v1=<hex>" mit HMAC-SHA256 über "<t>.<body>" (Schutz vor Wiederholung). */
export function signPayload(secret: string, body: string, timestamp: number) {
  const sig = createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
  return `t=${timestamp},v1=${sig}`;
}

type BookingForPayload = {
  id: string;
  startTime: Date;
  endTime: Date;
  status: string;
  meetingUrl: string | null;
  notes: string | null;
  language: Language;
  hostId: string;
  hostWished: boolean;
  eventTypeId: string;
  attendees?: { name: string; email: string | null; company: string | null; phone: string | null; isGuest: boolean }[];
  intakeAnswers?: unknown;
  cancelReason: string | null;
  closedBy: ClosedBy | null;
  rescheduledFromId: string | null;
  groupId: string | null;
  seriesId: string | null;
  followUpAllowed: boolean;
  noShowAt: Date | null;
};

export function bookingPayload(b: BookingForPayload) {
  return {
    id: b.id,
    eventTypeId: b.eventTypeId,
    hostId: b.hostId,
    /** Der Kunde hat sich diese Person ausgesucht */
    hostWished: b.hostWished,
    start: b.startTime.toISOString(),
    end: b.endTime.toISOString(),
    status: b.status,
    meetingUrl: b.meetingUrl,
    notes: b.notes,
    /** In dieser Sprache wurde gebucht: "de" oder "en" */
    language: langTag(b.language),
    intakeAnswers: Array.isArray(b.intakeAnswers) ? b.intakeAnswers : undefined,
    /** `email` ist nur leer, wenn das Team den Termin für jemanden ohne Adresse eingetragen hat */
    attendees: (b.attendees ?? []).map((a) => ({ name: a.name, email: a.email, company: a.company, phone: a.phone, isGuest: a.isGuest })),
    rescheduledFromId: b.rescheduledFromId,
    /** Bei allen gleich, die zum selben Gruppentermin kommen. null = eigener Termin */
    groupId: b.groupId,
    /** Bei allen gleich, die das Team auf einmal als Serie eingetragen hat. null = einzelner Termin */
    seriesId: b.seriesId,
    cancelReason: b.cancelReason,
    closedBy: b.closedBy,
    /** Der Kunde ist mit einer Nachricht nach dem Termin einverstanden */
    followUpAllowed: b.followUpAllowed,
    noShow: b.noShowAt !== null,
  };
}

/**
 * Schickt ein Ereignis an einen Webhook und protokolliert das Ergebnis. Liefert den Fehlertext oder null.
 * Bei einer Wiederholung bleibt `deliveryId` gleich, damit Empfänger doppelte Ereignisse erkennen.
 */
export async function deliverWebhook(
  hook: { id: string; url: string; secret: string },
  event: string,
  data: unknown,
  { createdAt = new Date().toISOString(), deliveryId = randomUUID() }: { createdAt?: string; deliveryId?: string } = {},
) {
  const body = JSON.stringify({ event, createdAt, data });
  let statusCode: number | null = null;
  let error: string | null = null;
  try {
    statusCode = await postToCustomer(hook.url, body, {
      "Content-Type": "application/json",
      "User-Agent": "Kalenderbuchung-Webhook/1",
      "X-Kalender-Event": event,
      "X-Kalender-Delivery": deliveryId,
      "X-Kalender-Signature": signPayload(decryptSecret(hook.secret), body, Math.floor(Date.now() / 1000)),
    });
    if (statusCode < 200 || statusCode > 299) error = `HTTP ${statusCode}`;
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  }
  await db.webhookDelivery
    .create({ data: { webhookId: hook.id, event, statusCode, error: error?.slice(0, 500) } })
    .catch(() => {});
  return error;
}
