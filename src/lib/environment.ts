import { appUrl } from "@/lib/appUrl";
import { both, type Both } from "@/lib/texts/team";

type Env = Record<string, string | undefined>;
type Area = "secrets" | "database" | "address" | "signIn" | "mail" | "calendar" | "background";
export type Finding = { area: Area; text: Both };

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
  const add = (area: Area, wrong: unknown, text: Both) => {
    if (wrong) out.push({ area, text });
  };
  const live = !isLocal(env);

  add("database", !env.DATABASE_URL, both("DATABASE_URL fehlt: ohne Datenbank läuft nichts.", "DATABASE_URL is missing: nothing works without a database."));

  add("secrets", !env.AUTH_SECRET, both("AUTH_SECRET fehlt: Anmelden geht nicht. Erzeugen mit: openssl rand -base64 32", "AUTH_SECRET is missing: signing in is not possible. Create one with: openssl rand -base64 32"));
  add("secrets", env.AUTH_SECRET && env.AUTH_SECRET.length < 32, both("AUTH_SECRET ist zu kurz. Bitte einen zufälligen Wert mit mindestens 32 Zeichen setzen.", "AUTH_SECRET is too short. Please set a random value of at least 32 characters."));

  add("address", !env.APP_URL && !env.AUTH_URL, both("APP_URL fehlt: Links in Mails zeigen auf localhost.", "APP_URL is missing: links in emails point to localhost."));
  add("address", live && !appUrl(env).startsWith("https://"), both("APP_URL beginnt nicht mit https://: Anmeldungen und Kundendaten gehen unverschlüsselt durchs Netz.", "APP_URL does not start with https://: sign-ins and customer data travel across the network unencrypted."));

  add("signIn", !env.AUTH_GOOGLE_ID && !env.AUTH_MICROSOFT_ENTRA_ID_ID, both("Weder Google noch Microsoft ist eingerichtet: niemand kann sich anmelden.", "Neither Google nor Microsoft is set up: no one can sign in."));
  add("signIn", env.AUTH_GOOGLE_ID && !env.AUTH_GOOGLE_SECRET, both("AUTH_GOOGLE_SECRET fehlt: Die Anmeldung mit Google geht nicht.", "AUTH_GOOGLE_SECRET is missing: signing in with Google is not possible."));
  add("signIn", env.AUTH_MICROSOFT_ENTRA_ID_ID && !env.AUTH_MICROSOFT_ENTRA_ID_SECRET, both("AUTH_MICROSOFT_ENTRA_ID_SECRET fehlt: Die Anmeldung mit Microsoft geht nicht.", "AUTH_MICROSOFT_ENTRA_ID_SECRET is missing: signing in with Microsoft is not possible."));

  add("calendar", live && env.DEMO_CALENDAR === "1", both("DEMO_CALENDAR=1 ist aktiv: Termine landen in keinem echten Kalender.", "DEMO_CALENDAR=1 is active: appointments are not added to any real calendar."));

  add("mail", live && !env.SMTP_HOST, both("SMTP_HOST fehlt: Bestätigungen, Einladungen und Erinnerungen werden nicht verschickt.", "SMTP_HOST is missing: confirmations, invitations and reminders are not sent."));
  add("mail", live && env.SMTP_HOST && /^$|@example\.(com|org|net)>?$/.test(env.MAIL_FROM?.trim() ?? ""), both("MAIL_FROM fehlt oder ist noch das Beispiel. Eintragen: die eigene Absender-Adresse, z.B. termine@firma.de", "MAIL_FROM is missing or is still the example. Enter your own sender address, e.g. appointments@company.com"));

  add("background", env.CRON_SECRET && env.CRON_SECRET.length < 16, both("CRON_SECRET ist zu kurz, bitte mindestens 16 zufällige Zeichen.", "CRON_SECRET is too short, please use at least 16 random characters."));
  add("background", env.DISABLE_REMINDER_LOOP === "1" && !env.CRON_SECRET, both("DISABLE_REMINDER_LOOP=1 ohne CRON_SECRET: Erinnerungen und Wiederholungen laufen nicht.", "DISABLE_REMINDER_LOOP=1 without CRON_SECRET: reminders and retries do not run."));
  return out;
}
