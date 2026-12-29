import { db } from "@/lib/db";
import { runDueJobs } from "@/lib/jobs";
import { sendDueReminders } from "@/lib/reminders";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** Ein Durchlauf der Hintergrundarbeit: Erinnerungen verschicken und Liegengebliebenes nachholen. */
export async function runBackgroundWork() {
  const [sent, retried] = await Promise.allSettled([sendDueReminders(), runDueJobs()]);
  for (const r of [sent, retried]) if (r.status === "rejected") console.error("[hintergrund] Durchlauf fehlgeschlagen", r.reason);
  return { sent: sent.status === "fulfilled" ? sent.value : 0, retried: retried.status === "fulfilled" ? retried.value : 0 };
}

/** Löscht, was niemand mehr braucht: abgelaufene Anmeldungen, alte Protokolle und aufgegebene Nachrichten mit Kundendaten. */
export async function cleanUp(now = new Date()) {
  const monthAgo = new Date(now.getTime() - 30 * DAY);
  await db.session.deleteMany({ where: { expires: { lt: now } } });
  await db.webhookDelivery.deleteMany({ where: { createdAt: { lt: monthAgo } } });
  await db.job.deleteMany({ where: { failedAt: { lt: monthAgo } } });
  await db.invitation.deleteMany({ where: { acceptedAt: null, expiresAt: { lt: monthAgo } } });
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
