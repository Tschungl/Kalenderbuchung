import { KEPT_DAYS } from "@/lib/activity";
import { checkCalendars, reportBrokenCalendars } from "@/lib/calendarCheck";
import { askAboutDeclined, askAboutGone, syncCalendars } from "@/lib/calendarSync";
import { eraseExpired } from "@/lib/customerData";
import { db } from "@/lib/db";
import { warnAboutKeys } from "@/lib/integrations/keyExpiry";
import { runDueJobs } from "@/lib/jobs";
import { sendDueReminders, sendFollowUps } from "@/lib/reminders";
import { settleRequests } from "@/lib/requests";
import { keepZoomConnected } from "@/lib/zoom";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** So oft wird nachgesehen, ob die Kalender aller Gastgeber noch erreichbar sind, Zoom verbunden bleibt und API-Schlüssel ablaufen */
const CONNECTION_CHECK_MS = 6 * 60 * MINUTE;

let connectionsCheckedAt = 0;

/** Läuft neben allem anderen her: Antwortet ein Anbieter nicht, sollen Erinnerungen und Mails nicht darauf warten. */
async function checkConnections() {
  await warnAboutKeys().catch((err) => console.error("[hintergrund] API-Schlüssel nicht geprüft", err));
  await checkCalendars().catch((err) => console.error("[hintergrund] Kalender nicht geprüft", err));
  await keepZoomConnected().catch((err) => console.error("[hintergrund] Zoom nicht geprüft", err));
}

/** Ein Durchlauf der Hintergrundarbeit: Erinnerungen, Nachrichten nach dem Termin, offene Anfragen, liegengebliebene Nachrichten, der Abgleich mit den Kalendern und getrennte Kalender. */
export async function runBackgroundWork() {
  if (Date.now() - connectionsCheckedAt > CONNECTION_CHECK_MS) {
    connectionsCheckedAt = Date.now();
    void checkConnections();
  }
  const results = await Promise.allSettled([sendDueReminders(), sendFollowUps(), settleRequests(), runDueJobs(), reportBrokenCalendars(), syncCalendars(), askAboutGone(), askAboutDeclined()]);
  const [sent, followUps, requests, retried, brokenCalendars, calendarChanges, askedGone, askedDeclined] = results.map((r) => {
    if (r.status === "fulfilled") return r.value;
    console.error("[hintergrund] Durchlauf fehlgeschlagen", r.reason);
    return 0;
  });
  return { sent, followUps, requests, retried, brokenCalendars, calendarChanges, asked: askedGone + askedDeclined };
}

/** Löscht, was niemand mehr braucht: abgelaufene Anmeldungen, alte Protokolle, aufgegebene Nachrichten und Kundendaten nach ihrer Frist. */
export async function cleanUp(now = new Date()) {
  const monthAgo = new Date(now.getTime() - 30 * DAY);
  await db.session.deleteMany({ where: { expires: { lt: now } } });
  await db.webhookDelivery.deleteMany({ where: { createdAt: { lt: monthAgo } } });
  await db.job.deleteMany({ where: { failedAt: { lt: monthAgo } } });
  await db.invitation.deleteMany({ where: { acceptedAt: null, expiresAt: { lt: monthAgo } } });
  await db.activity.deleteMany({ where: { at: { lt: new Date(now.getTime() - KEPT_DAYS * DAY) } } });
  const erased = await eraseExpired(now);
  if (erased.bookings || erased.negotiations) console.info(`[aufräumen] Kundendaten aus ${erased.bookings} Terminen und ${erased.negotiations} Gesprächen gelöscht`);
}

let started = false;

/** Startet den Minutentakt im Server-Prozess (siehe src/instrumentation.ts). */
export function startBackgroundLoop() {
  if (started || process.env.DISABLE_REMINDER_LOOP === "1") return;
  started = true;
  let running = false;
  let cleanedAt = 0;
  const tick = async () => {
    if (running) return; // Der letzte Durchlauf ist noch nicht fertig
    running = true;
    try {
      await runBackgroundWork();
      if (Date.now() - cleanedAt > DAY) {
        cleanedAt = Date.now();
        await cleanUp();
      }
    } catch (err) {
      console.error("[hintergrund] Aufräumen fehlgeschlagen", err);
    } finally {
      running = false;
    }
  };
  setTimeout(tick, 15_000).unref();
  setInterval(tick, MINUTE).unref();
}
