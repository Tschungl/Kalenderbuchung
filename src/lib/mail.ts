import nodemailer from "nodemailer";
import { dateFormat } from "@/lib/format";
import type { Locale } from "@/lib/texts/voice";

/** Ist ein Mailserver eingerichtet? Ohne ihn gehen keine Bestätigungen und Erinnerungen raus. */
export const mailEnabled = () => !!process.env.SMTP_HOST;

/**
 * E-Mail-Versand über SMTP. Ohne SMTP_HOST wird nur geloggt,
 * damit die App lokal auch ohne Mailserver läuft.
 */
const port = Number(process.env.SMTP_PORT) || 587;
const transporter = process.env.SMTP_HOST
  ? nodemailer.createTransport({
      pool: true, // Verbindung für mehrere Mails wiederverwenden
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } : undefined,
      // Ein stummer Mailserver soll die übrigen Nachrichten nicht minutenlang aufhalten, sie kommen später noch einmal dran
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 60_000,
    })
  : null;

/** Baut eine Verbindung auf und meldet sich an, ohne etwas zu verschicken. Wirft den Fehler des Mailservers. */
export const testMailServer = () => transporter!.verify();

/** Liefert false, wenn kein Mailserver eingerichtet ist. Fehler beim Versand kommen als Ausnahme. Antworten gehen an `replyTo`. */
export async function sendMail(to: string, subject: string, text: string, html?: string, replyTo?: string) {
  if (!transporter) {
    // Der Text enthält geheime Links und gehört im Betrieb nicht ins Protokoll
    const body = process.env.NODE_ENV === "production" ? "" : `\n${text}`;
    console.info(`[mail] (kein SMTP konfiguriert) an ${to}: ${subject}${body}`);
    return false;
  }
  await transporter.sendMail({ from: process.env.MAIL_FROM || "termine@example.com", to, replyTo, subject, text, html });
  return true;
}

export function formatDateTime(date: Date, timeZone: string, locale: Locale = "de-DE") {
  return dateFormat(locale, {
    timeZone,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(date);
}
