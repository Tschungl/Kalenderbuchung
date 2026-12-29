/** Wird beim Serverstart einmal aufgerufen. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const [{ environmentWarnings }, { protectStoredSecrets }, { db }, { startReminderLoop }] = await Promise.all([
    import("@/lib/environment"),
    import("@/lib/security/sessionStore"),
    import("@/lib/db"),
    import("@/lib/reminders"),
  ]);
  for (const warning of environmentWarnings()) console.warn(`[start] ${warning}`);

  // Vor der ersten Anfrage: danach liegen Anmeldungen und Kalender-Zugänge nicht mehr im Klartext in der Datenbank
  try {
    const { sessions, accounts, zoom, webhooks } = await protectStoredSecrets(db);
    if (sessions + accounts + zoom + webhooks > 0) {
      console.info(`[start] Zugangsdaten geschützt: ${accounts} Kalender, ${zoom} Zoom, ${webhooks} Webhooks, ${sessions} Anmeldungen`);
    }
  } catch (err) {
    console.error("[start] Zugangsdaten konnten nicht geschützt werden", err);
  }

  startReminderLoop();
}
