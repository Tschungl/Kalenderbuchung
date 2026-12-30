import { appUrl } from "@/lib/appUrl";

type Env = Record<string, string | undefined>;
type Area = "secrets" | "database" | "address" | "signIn" | "mail" | "calendar" | "background";
export type Finding = { area: Area; text: string };

const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:|$)/;
/** Läuft die App unter ihrer echten Adresse oder nur zum Ausprobieren auf dem eigenen Rechner? */
export const isLocal = (env: Env = process.env) => LOCAL.test(appUrl(env));

/**
 * Was an den Einstellungen (Umgebungsvariablen) für den echten Betrieb fehlt oder nicht passt, in Klartext.
 * Die App startet trotzdem, damit ein Update nie an einem fehlenden Komfort-Wert scheitert. Ob die Zugänge
 * auch funktionieren, prüft src/lib/setupCheck.ts.
 */
export function environmentFindings(env: Env = process.env): Finding[] {
  const out: Finding[] = [];
  const add = (area: Area, wrong: unknown, text: string) => {
    if (wrong) out.push({ area, text });
  };
  const live = !isLocal(env);

  add("database", !env.DATABASE_URL, "DATABASE_URL fehlt: ohne Datenbank läuft nichts.");

  add("secrets", !env.AUTH_SECRET, "AUTH_SECRET fehlt: Anmelden geht nicht. Erzeugen mit: openssl rand -base64 32");
  add("secrets", env.AUTH_SECRET && env.AUTH_SECRET.length < 32, "AUTH_SECRET ist zu kurz. Bitte einen zufälligen Wert mit mindestens 32 Zeichen setzen.");

  add("address", !env.APP_URL && !env.AUTH_URL, "APP_URL fehlt: Links in Mails zeigen auf localhost.");
  add("address", live && !appUrl(env).startsWith("https://"), "APP_URL beginnt nicht mit https://: Anmeldungen und Kundendaten gehen unverschlüsselt durchs Netz.");

  add("signIn", !env.AUTH_GOOGLE_ID && !env.AUTH_MICROSOFT_ENTRA_ID_ID, "Weder Google noch Microsoft ist eingerichtet: niemand kann sich anmelden.");
  add("signIn", env.AUTH_GOOGLE_ID && !env.AUTH_GOOGLE_SECRET, "AUTH_GOOGLE_SECRET fehlt: Die Anmeldung mit Google geht nicht.");
  add("signIn", env.AUTH_MICROSOFT_ENTRA_ID_ID && !env.AUTH_MICROSOFT_ENTRA_ID_SECRET, "AUTH_MICROSOFT_ENTRA_ID_SECRET fehlt: Die Anmeldung mit Microsoft geht nicht.");

  add("calendar", live && env.DEMO_CALENDAR === "1", "DEMO_CALENDAR=1 ist aktiv: Termine landen in keinem echten Kalender.");

  add("mail", live && !env.SMTP_HOST, "SMTP_HOST fehlt: Bestätigungen, Einladungen und Erinnerungen werden nicht verschickt.");
  add("mail", live && env.SMTP_HOST && /^$|@example\.(com|org|net)>?$/.test(env.MAIL_FROM?.trim() ?? ""), "MAIL_FROM fehlt oder ist noch das Beispiel. Eintragen: die eigene Absender-Adresse, z.B. termine@firma.de");

  add("background", env.CRON_SECRET && env.CRON_SECRET.length < 16, "CRON_SECRET ist zu kurz, bitte mindestens 16 zufällige Zeichen.");
  add("background", env.DISABLE_REMINDER_LOOP === "1" && !env.CRON_SECRET, "DISABLE_REMINDER_LOOP=1 ohne CRON_SECRET: Erinnerungen und Wiederholungen laufen nicht.");
  return out;
}
