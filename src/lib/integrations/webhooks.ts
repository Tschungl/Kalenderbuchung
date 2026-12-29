import { createHmac, randomBytes } from "crypto";
import { db } from "@/lib/db";
import { decryptSecret, encryptSecret } from "@/lib/security/crypto";
import { postToCustomer } from "@/lib/security/outbound";

export const WEBHOOK_EVENTS = ["booking.created", "booking.cancelled", "booking.rescheduled", "negotiation.approval_requested"] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

export const WEBHOOK_EVENT_LABEL: Record<WebhookEvent, string> = {
  "booking.created": "Termin gebucht",
  "booking.cancelled": "Termin abgesagt",
  "booking.rescheduled": "Termin verschoben",
  "negotiation.approval_requested": "Freigabe für Ausnahmezeit angefragt",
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
  hostId: string;
  eventTypeId: string;
  attendees?: { name: string; email: string; isGuest: boolean }[];
  intakeAnswers?: unknown;
};

export function bookingPayload(b: BookingForPayload) {
  return {
    id: b.id,
    eventTypeId: b.eventTypeId,
    hostId: b.hostId,
    start: b.startTime.toISOString(),
    end: b.endTime.toISOString(),
    status: b.status,
    meetingUrl: b.meetingUrl,
    notes: b.notes,
    intakeAnswers: Array.isArray(b.intakeAnswers) ? b.intakeAnswers : undefined,
    attendees: (b.attendees ?? []).map((a) => ({ name: a.name, email: a.email, isGuest: a.isGuest })),
  };
}

/**
 * Löst ein Ereignis für alle passenden Webhooks der Organisation aus.
 * Fehler werden protokolliert, aber nie an den Aufrufer weitergereicht:
 * eine kaputte Kunden-URL darf keine Buchung verhindern.
 */
export async function emitWebhook(organizationId: string, event: WebhookEvent, data: unknown) {
  try {
    const hooks = await db.webhook.findMany({ where: { organizationId, active: true, events: { has: event } } });
    await Promise.all(hooks.map((h) => deliverWebhook(h, event, data)));
  } catch (err) {
    console.error("[webhook] Auslösen fehlgeschlagen", err);
  }
}

/** Schickt ein Ereignis an einen Webhook und protokolliert das Ergebnis. Liefert den Fehlertext oder null. */
export async function deliverWebhook(hook: { id: string; url: string; secret: string }, event: string, data: unknown) {
  const body = JSON.stringify({ event, createdAt: new Date().toISOString(), data });
  let statusCode: number | null = null;
  let error: string | null = null;
  try {
    statusCode = await postToCustomer(hook.url, body, {
      "Content-Type": "application/json",
      "User-Agent": "Kalenderbuchung-Webhook/1",
      "X-Kalender-Event": event,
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
