/**
 * Prüft beim Start, ob die Einstellungen (Umgebungsvariablen) für den echten Betrieb passen.
 * Liefert Hinweise in Klartext. Die App startet trotzdem, damit ein Update nie an einem
 * fehlenden Komfort-Wert scheitert.
 */
export function environmentWarnings(env: Record<string, string | undefined> = process.env): string[] {
  const out: string[] = [];
  const url = env.APP_URL ?? env.AUTH_URL ?? "";
  const live = url.startsWith("https://");
  if (!env.DATABASE_URL) out.push("DATABASE_URL fehlt: ohne Datenbank läuft nichts.");
  if (!env.AUTH_SECRET) out.push("AUTH_SECRET fehlt: Anmelden geht nicht. Erzeugen mit: openssl rand -base64 32");
  else if (env.AUTH_SECRET.length < 32) out.push("AUTH_SECRET ist zu kurz. Bitte einen zufälligen Wert mit mindestens 32 Zeichen setzen.");
  if (!url) out.push("APP_URL fehlt: Links in Mails zeigen auf localhost.");
  else if (!live && !/^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(url)) out.push("APP_URL beginnt nicht mit https://: Anmeldungen und Kundendaten gehen unverschlüsselt durchs Netz.");
  if (!env.AUTH_GOOGLE_ID && !env.AUTH_MICROSOFT_ENTRA_ID_ID) out.push("Weder Google noch Microsoft ist eingerichtet: niemand kann sich anmelden.");
  if (live && env.DEMO_CALENDAR === "1") out.push("DEMO_CALENDAR=1 ist aktiv: Termine landen in keinem echten Kalender.");
  if (live && !env.SMTP_HOST) out.push("SMTP_HOST fehlt: Bestätigungen, Einladungen und Erinnerungen werden nicht verschickt.");
  if (env.CRON_SECRET && env.CRON_SECRET.length < 16) out.push("CRON_SECRET ist zu kurz, bitte mindestens 16 zufällige Zeichen.");
  return out;
}
