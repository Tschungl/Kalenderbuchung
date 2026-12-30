import { randomUUID } from "crypto";
import { Prisma, type BookingStatus } from "@prisma/client";
import { runAfterResponse } from "@/lib/background";
import { forgetBusy } from "@/lib/busyCache";
import { cancelCalendarEvent, placeOf, updateCalendarEvent, type EventPlace } from "@/lib/calendar";
import type { Unfinished } from "@/lib/bookingEffects";
import type { Actor } from "@/lib/bookingMails";
import { db } from "@/lib/db";
import { groupTitle, takenIn } from "@/lib/group";
import { WEBHOOK_EVENT_LABEL, deliverWebhook, type WebhookEvent } from "@/lib/integrations/webhooks";
import { sendMail } from "@/lib/mail";
import type { AddressedMail } from "@/lib/mailLayout";
import { inTurn } from "@/lib/parallel";
import { both, type Both } from "@/lib/texts/team";

/**
 * Nacharbeiten: Mails, Webhooks und das Aufräumen in fremden Kalendern.
 *
 * Sie stehen in der Datenbank, bis sie geklappt haben. Fällt der Mailserver kurz aus oder startet die
 * App neu, geht deshalb nichts verloren. Der erste Versuch läuft direkt nach der Antwort an den
 * Kunden, alle weiteren übernimmt der Minutentakt (src/lib/loop.ts).
 */
type Work = {
  /** `onlyIf`: nur schicken, solange die Buchung noch diesen Stand hat. Eine verspätete Bestätigung für einen abgesagten Termin verwirrt. */
  mail: AddressedMail & { onlyIf?: { bookingId: string; status: BookingStatus }; id?: string; createdAt?: string };
  webhook: { webhookId: string; event: WebhookEvent; createdAt: string; data: unknown };
  calendar: EventPlace;
  zoom: { userId: string; meetingId: string };
  seats: { groupId: string };
  /** Nur nach einem Absturz: ein Termin, der reserviert, aber noch nicht fertig ist (siehe src/lib/unfinished.ts) */
  finish: Unfinished;
  /** Nur nach einem Absturz: die eine Mail zu einer Serie, die gerade eingetragen wurde (siehe src/lib/series.ts) */
  series: { seriesId: string; by: Actor };
};
type Kind = keyof Work;
/** `delayMs`: frühestens nach dieser Zeit, sonst direkt nach der Anfrage */
export type NewJob = { [K in Kind]: { kind: K; payload: Work[K]; expiresAt?: Date; delayMs?: number } }[Kind];
type JobRow = { id: number; kind: Kind; payload: unknown; attempts: number; expiresAt: Date | null };

/** So lange gehört ein neuer Eintrag dem Versuch direkt nach der Anfrage, erst danach dem Minutentakt */
const FIRST_TRY_MS = 60_000;
/** Bricht die App mitten in der Arbeit ab, versucht es nach dieser Zeit jemand anderes */
const LEASE_MS = 5 * 60_000;
/** Abstände zwischen den Versuchen in Minuten, zusammen gut ein Tag. Danach wird aufgegeben. */
const RETRY_AFTER_MIN = [1, 5, 20, 60, 180, 480, 720];
const BATCH = 100;

const HANDLERS: { [K in Kind]: (work: Work[K], jobId: number, attempts: number) => Promise<void> } = {
  async mail({ to, onlyIf, subject, text, html, ...more }) {
    if (onlyIf) {
      const booking = await db.booking.findUnique({ where: { id: onlyIf.bookingId }, select: { status: true } });
      if (booking?.status !== onlyIf.status) return;
    }
    await sendMail(to, subject, text, html, more);
  },
  async webhook({ webhookId, event, createdAt, data }, jobId) {
    const hook = await db.webhook.findFirst({ where: { id: webhookId, active: true } });
    if (!hook) return;
    const error = await deliverWebhook(hook, event, data, { createdAt, deliveryId: String(jobId) });
    if (error) throw new Error(error);
  },
  async calendar(place) {
    await cancelCalendarEvent(place);
    forgetBusy(place.userId);
  },
  async seats({ groupId }) {
    // Kommen viele auf einmal dazu, stimmt die Zahl meistens schon, wenn der Nächste dran ist
    await inTurn<number | undefined>(`seats ${groupId}`, async (written) => {
      for (let tries = 0; tries < 5; tries++) {
        const booking = await db.booking.findFirst({ where: { groupId, status: "CONFIRMED", googleEventId: { not: null }, calendarGoneAt: null }, include: { eventType: true, host: { select: { language: true } } } });
        const taken = await takenIn(db, { groupId });
        // Kommt währenddessen jemand dazu, stünde sonst vielleicht die ältere Zahl im Kalender
        if (!booking || !taken || taken === written) break;
        await updateCalendarEvent(placeOf(booking)!, { summary: groupTitle(booking.eventType, taken, booking.host.language) });
        written = taken;
      }
      return written;
    });
  },
  // Diese drei legen selbst Nacharbeiten an, deshalb werden sie erst hier geladen
  async zoom({ userId, meetingId }) {
    await (await import("@/lib/zoom")).deleteZoomMeeting(userId, meetingId);
  },
  async finish(work, jobId, attempts) {
    await (await import("@/lib/unfinished")).finishBooking(work, jobId, attempts);
  },
  async series({ seriesId, by }, jobId) {
    await (await import("@/lib/series")).tellSeries(seriesId, by, jobId);
  },
};

/** Legt Nacharbeiten ab, am besten in derselben Transaktion wie die Änderung, zu der sie gehören. */
export async function enqueue(client: Prisma.TransactionClient, organizationId: string, jobs: NewJob[]): Promise<number[]> {
  if (!jobs.length) return [];
  const now = Date.now();
  const identity = () => ({ id: randomUUID(), createdAt: new Date(now).toISOString() });
  const rows = await client.job.createManyAndReturn({
    data: jobs.map(({ kind, payload, expiresAt, delayMs = FIRST_TRY_MS }) => ({
      organizationId, kind, payload: (kind === "mail" ? { ...payload, ...identity() } : payload) as Prisma.InputJsonValue, expiresAt, runAt: new Date(now + delayMs),
    })),
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

/** Ereignisse für alle Webhooks der Organisation, die sie abonniert haben */
export async function webhookJobs(client: Prisma.TransactionClient, organizationId: string, events: { event: WebhookEvent; data: unknown }[]): Promise<NewJob[]> {
  const hooks = await client.webhook.findMany({ where: { organizationId, active: true }, select: { id: true, events: true } });
  const createdAt = new Date().toISOString();
  return events.flatMap(({ event, data }) =>
    hooks.filter((h) => h.events.includes(event)).map((h): NewJob => ({ kind: "webhook", payload: { webhookId: h.id, event, createdAt, data } })),
  );
}

/** Erledigt diese Einträge, sobald die Antwort beim Kunden ist. */
export async function runSoon(ids: number[]) {
  if (ids.length) await runAfterResponse(() => runJobs(ids));
}

/** Kurzform für eigenständige Nacharbeiten ohne umgebende Transaktion */
export async function enqueueAndRun(organizationId: string, jobs: NewJob[]) {
  await runSoon(await enqueue(db, organizationId, jobs));
}

/** Erster Versuch für neue Einträge. Was schon jemand übernommen hat, bleibt dort. */
export async function runJobs(ids: number[]) {
  await work(await claim(Prisma.sql`"id" = ANY(${ids}) AND "attempts" = 0`));
}

/** Holt alles nach, was noch offen ist, auf Wunsch nur für eine Organisation. Liefert die Anzahl der Versuche. */
export async function runDueJobs(organizationId?: string): Promise<number> {
  const mine = organizationId ? Prisma.sql`AND "organizationId" = ${organizationId}` : Prisma.empty;
  let total = 0;
  for (;;) {
    const jobs = await claim(Prisma.sql`"runAt" <= ${new Date()} ${mine}`);
    await work(jobs);
    total += jobs.length;
    if (jobs.length < BATCH) return total;
  }
}

/** Was nach allen Versuchen nicht geklappt hat, in Worten für das Dashboard */
export async function failedJobs(organizationId: string) {
  const jobs = await db.job.findMany({
    where: { organizationId, failedAt: { not: null } },
    orderBy: { failedAt: "desc" },
    take: 10,
    select: { id: true, kind: true, payload: true, lastError: true },
  });
  return jobs.map((job) => ({ id: job.id, text: describe(job.kind as Kind, job.payload), error: job.lastError }));
}

function describe(kind: Kind, payload: unknown): Both {
  if (kind === "mail") {
    const { to, subject } = payload as Work["mail"];
    return both(`E-Mail an ${to}: ${subject}`, `Email to ${to}: ${subject}`);
  }
  if (kind === "webhook") {
    const event = WEBHOOK_EVENT_LABEL[(payload as Work["webhook"]).event];
    return both(`Webhook „${event.de}“`, `Webhook “${event.en}”`);
  }
  if (kind === "seats") return both("Anzahl der Teilnehmer im Kalender ändern", "Change the number of participants in the calendar");
  if (kind === "finish") return both("Unterbrochene Buchung in den Kalender eintragen", "Add an interrupted booking to the calendar");
  if (kind === "series") return both("E-Mail zu einer Serie von Terminen", "Email about a series of appointments");
  return kind === "zoom" ? both("Zoom-Meeting eines abgesagten Termins löschen", "Delete the Zoom meeting of a cancelled appointment") : both("Abgesagten Termin aus dem Kalender löschen", "Delete a cancelled appointment from the calendar");
}

/** Beginnt mit einer aufgegebenen Nacharbeit von vorn. */
export async function retryJob(organizationId: string, id: number) {
  const { count } = await db.job.updateMany({
    where: { id, organizationId, failedAt: { not: null } },
    data: { failedAt: null, attempts: 0, runAt: new Date(Date.now() + FIRST_TRY_MS) },
  });
  if (count) await runSoon([id]);
}

/** Reserviert Einträge, damit bei mehreren App-Instanzen nie zwei dasselbe erledigen. */
function claim(which: Prisma.Sql) {
  return db.$queryRaw<JobRow[]>`
    UPDATE "Job" SET "attempts" = "attempts" + 1, "runAt" = ${new Date(Date.now() + LEASE_MS)}
    WHERE "id" IN (
      SELECT "id" FROM "Job" WHERE "failedAt" IS NULL AND ${which}
      ORDER BY "runAt", "id" LIMIT ${BATCH} FOR UPDATE SKIP LOCKED
    )
    RETURNING "id", "kind", "payload", "attempts", "expiresAt"`;
}

/** Alles gleichzeitig, nur Ereignisse für denselben Webhook kommen der Reihe nach an. */
async function work(jobs: JobRow[]) {
  const lanes = new Map<string, JobRow[]>();
  for (const job of jobs.sort((a, b) => a.id - b.id)) {
    const lane = job.kind === "webhook" ? (job.payload as Work["webhook"]).webhookId : String(job.id);
    lanes.set(lane, [...(lanes.get(lane) ?? []), job]);
  }
  await Promise.all(
    [...lanes.values()].map(async (lane) => {
      for (const job of lane) await attempt(job);
    }),
  );
}

async function attempt(job: JobRow) {
  try {
    if (!job.expiresAt || job.expiresAt > new Date()) {
      const handler = HANDLERS[job.kind] as (work: unknown, jobId: number, attempts: number) => Promise<void>;
      await handler(job.payload, job.id, job.attempts);
    }
    await db.job.deleteMany({ where: { id: job.id } });
  } catch (err) {
    const wait = isPermanent(err) ? undefined : RETRY_AFTER_MIN[job.attempts - 1];
    const lastError = (err instanceof Error ? err.message : String(err)).slice(0, 500);
    console.error(`[nacharbeit] ${job.kind} ${job.id}, Versuch ${job.attempts}${wait ? `, weiter in ${wait} min` : ", aufgegeben"}: ${lastError}`);
    await db.job.updateMany({
      where: { id: job.id },
      data: wait ? { lastError, runAt: new Date(Date.now() + wait * 60_000) } : { lastError, failedAt: new Date() },
    });
  }
}

/** Hat der Mailserver die Adresse endgültig abgelehnt (z.B. vertippt), helfen weitere Versuche nicht. */
function isPermanent(err: unknown) {
  const { code, responseCode = 0 } = (err ?? {}) as { code?: string; responseCode?: number };
  return code === "EENVELOPE" && responseCode >= 500;
}
