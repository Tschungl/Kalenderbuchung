import { createHmac, randomUUID } from "node:crypto";
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { appUrl } from "@/lib/appUrl";
import { db } from "@/lib/db";
import { environmentFindings, isLocal, type Finding } from "@/lib/environment";
import { mailEnabled, sendMail, testMailServer } from "@/lib/mail";
import { microsoftTokenUrl } from "@/lib/microsoft";
import { NEGOTIATION_MODEL, negotiationAvailable } from "@/lib/negotiation/agent";
import { operatorList } from "@/lib/operator";
import { readableSecret } from "@/lib/security/crypto";
import { clientIp, normalizeIp } from "@/lib/security/http";
import { ownTenantOnly, signupList } from "@/lib/signup";
import { ZOOM_TOKEN_URL, zoomBasicAuth, zoomEnabled, zoomRedirectUri } from "@/lib/zoom";

/**
 * Prüft vor dem Livegang, ob alles eingerichtet ist und wirklich funktioniert: Datenbank, Adresse, Anmeldung, Mails,
 * KI-Assistent und Hintergrundarbeit. Aufruf im Terminal: docker compose exec app node pruefen.mjs
 * oder im Dashboard unter „Betrieb“ (siehe src/lib/operator.ts).
 *
 * Jede Zeile sagt in Klartext, was zu tun ist. Zugangsdaten stehen nie im Ergebnis.
 */
export type State = "ok" | "hint" | "error" | "off";
export type Check = { name: string; state: State; text: string };

const TIMEOUT_MS = 15_000;
const ok = (text: string) => ({ state: "ok" as const, text });
const hint = (text: string) => ({ state: "hint" as const, text });
const error = (text: string) => ({ state: "error" as const, text });
const off = (text: string) => ({ state: "off" as const, text });
type Result = Omit<Check, "name">;

/** Weist den Aufruf aus dem Terminal aus. Wer AUTH_SECRET kennt, darf prüfen. pruefen.mjs rechnet genauso. */
export const setupToken = () => createHmac("sha256", process.env.AUTH_SECRET ?? "").update("einrichtung").digest("hex");

/** Diese Prüfungen fragen andere Server und dauern deshalb ein paar Sekunden */
const REMOTE = ["Adresse", "Google", "Microsoft", "E-Mail", "KI-Assistent", "Zoom"];

/** `remote: false` lässt weg, wofür andere Server antworten müssen */
export async function checkSetup({ testMail, remote = true }: { testMail?: string; remote?: boolean } = {}): Promise<Check[]> {
  const findings = environmentFindings();
  const wrong = (area: Finding["area"]) => findings.filter((f) => f.area === area).map((f) => f.text).join(" ");
  /** Was schon an den Einstellungen nicht stimmt, muss niemand mehr ausprobieren */
  const unless = (problem: string, check: () => Promise<Result> | Result) => (problem ? error(problem) : check());

  const checks: Record<string, () => Promise<Result> | Result> = {
    Datenbank: () => unless(wrong("database"), database),
    Schlüssel: () => unless(wrong("secrets"), secrets),
    Adresse: () => unless(wrong("address"), address),
    Google: () => unless(wrong("signIn"), google),
    Microsoft: microsoft,
    "Neue Konten": newAccounts,
    Betreiber: operators,
    Kalender: () => unless(wrong("calendar"), () => ok("Echte Kalender, kein Demo-Modus")),
    "E-Mail": () => unless(wrong("mail"), () => mail(testMail)),
    "KI-Assistent": assistant,
    Zoom: zoom,
    Hintergrund: () => unless(wrong("background"), background),
    Datensicherung: backups,
    Impressum: imprint,
  };
  return Promise.all(
    Object.entries(checks).filter(([name]) => remote || !REMOTE.includes(name)).map(async ([name, check]) => {
      try {
        return { name, ...(await check()) };
      } catch (err) {
        return { name, ...error(`Prüfung fehlgeschlagen: ${reason(err)}`) };
      }
    }),
  );
}

const NO_ANSWER = "keine Antwort";
/** Der eigentliche Grund steckt bei fetch oft eine Ebene tiefer */
function reason(err: unknown): string {
  const { cause, message, name } = err as Error & { cause?: { code?: string; message?: string } };
  if (name === "TimeoutError") return NO_ANSWER;
  return cause?.code ?? cause?.message ?? message ?? String(err);
}

// ---------- Datenbank und Schlüssel ----------

async function database(): Promise<Result> {
  const [{ now, unfinished }] = await db.$queryRaw<{ now: Date; unfinished: number }[]>`
    SELECT now() AS now, (SELECT count(*)::int FROM "_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL) AS unfinished`;
  if (unfinished) return error("Eine Umstellung der Datenbank ist abgebrochen. Den Grund zeigt: docker compose logs app");
  const seconds = Math.round(Math.abs(Date.now() - now.getTime()) / 1000);
  if (seconds > 30) return error(`Die Uhren von App und Datenbank gehen ${seconds} Sekunden auseinander. Erinnerungen kämen zur falschen Zeit.`);
  return ok("Antwortet, alle Umstellungen sind eingespielt");
}

async function secrets(): Promise<Result> {
  const encrypted = { startsWith: "enc1:" };
  const [account, zoomAccount, webhook, people] = await Promise.all([
    db.account.findFirst({ where: { refresh_token: encrypted }, select: { refresh_token: true } }),
    db.zoomConnection.findFirst({ where: { refreshToken: encrypted }, select: { refreshToken: true } }),
    db.webhook.findFirst({ where: { secret: encrypted }, select: { secret: true } }),
    db.user.count(),
  ]);
  const stored = [account?.refresh_token, zoomAccount?.refreshToken, webhook?.secret].filter((s) => !!s) as string[];
  if (stored.some((secret) => readableSecret(secret) === null)) {
    return error("Gespeicherte Kalender-Zugänge lassen sich nicht mehr lesen, weil sich ENCRYPTION_KEY oder AUTH_SECRET geändert hat. Den alten Wert wieder eintragen, sonst müssen sich alle neu anmelden.");
  }
  if (!process.env.ENCRYPTION_KEY && people === 0) {
    return hint("Am besten jetzt noch einen eigenen ENCRYPTION_KEY setzen (openssl rand -base64 32). Nach der ersten Anmeldung lässt er sich nicht mehr ohne Weiteres ändern.");
  }
  return ok("Zugänge zu Kalendern werden verschlüsselt gespeichert");
}

// ---------- Adresse ----------

/** Aufrufe, die diese App gerade über ihre öffentliche Adresse an sich selbst schickt */
const echoes = new Set<string>();
/** Eine Adresse, die es nicht gibt (für Beispiele reserviert) */
const MADE_UP_VISITOR = "203.0.113.77";

type Echo = { visitor: string; cloudflare: string | null };

/** Antwort auf den eigenen Aufruf, siehe src/app/api/setup/route.ts */
export function echoFor(id: string, headers: Headers): Echo | null {
  return echoes.has(id) ? { visitor: clientIp(headers), cloudflare: headers.get("cf-connecting-ip") } : null;
}

const CONNECTION_ERRORS: Record<string, string> = {
  ENOTFOUND: "Zu dieser Domain gibt es keinen DNS-Eintrag. Beim Domain-Anbieter einen A-Eintrag auf die IP-Adresse des Servers anlegen.",
  EAI_AGAIN: "Der Server kann keine Domains auflösen. DNS-Einstellungen des Servers prüfen.",
  ECONNREFUSED: "Dort antwortet niemand. Läuft der Reverse Proxy, und ist Port 443 offen?",
  CERT_HAS_EXPIRED: "Das HTTPS-Zertifikat ist abgelaufen.",
  ERR_TLS_CERT_ALTNAME_INVALID: "Das HTTPS-Zertifikat gehört zu einer anderen Domain.",
  DEPTH_ZERO_SELF_SIGNED_CERT: "Das HTTPS-Zertifikat ist selbst erstellt, Browser zeigen eine Warnung. Holt der Reverse Proxy schon ein echtes?",
  SELF_SIGNED_CERT_IN_CHAIN: "Das HTTPS-Zertifikat ist selbst erstellt, Browser zeigen eine Warnung.",
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: "Dem HTTPS-Zertifikat fehlt das Zwischenzertifikat.",
};

async function address(): Promise<Result> {
  const url = appUrl();
  const id = randomUUID();
  echoes.add(id);
  try {
    const res = await fetch(`${url}/api/setup?echo=${id}`, {
      headers: { "X-Forwarded-For": MADE_UP_VISITOR },
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const target = res.headers.get("location");
    if (target) return error(`${url} leitet um auf ${target.split("?")[0]}. Kunden müssen die Buchungsseiten ohne Anmeldung davor erreichen.`);
    const echo = (await res.json().catch(() => null)) as Echo | null;
    if (!res.ok || !echo?.visitor) return error(`Unter ${url} antwortet etwas anderes als diese App (Status ${res.status}). Der Reverse Proxy muss auf Port 3000 der App zeigen.`);
    if (isLocal()) return ok(`Läuft unter ${url}, nur auf diesem Rechner`);
    if (echo.visitor === normalizeIp(MADE_UP_VISITOR)) {
      return error("Besucher können ihre Adresse fälschen und so den Schutz vor Massenanfragen umgehen. TRUSTED_PROXIES auf die Zahl der Reverse Proxys vor der App setzen, meist 1.");
    }
    if (echo.cloudflare && echo.visitor !== normalizeIp(echo.cloudflare)) {
      return hint("Erreichbar. Von Besuchern sieht die App aber nur die Adresse von Cloudflare, alle teilen sich ein Kontingent. TRUSTED_PROXIES=2 setzen und den eigenen Reverse Proxy die Adresse weiterreichen lassen.");
    }
    return ok(`${url} ist von außen erreichbar, das Zertifikat ist gültig`);
  } catch (err) {
    const code = reason(err);
    // Viele Router lassen einen Server im eigenen Netz nicht an seine öffentliche Adresse
    if (code === NO_ANSWER || code === "ETIMEDOUT") return hint(`${url} antwortet dem Server selbst nicht. Das kann am Router liegen, deshalb bitte mit dem Handy ohne WLAN aufrufen.`);
    return error(`${url} ist nicht erreichbar. ${CONNECTION_ERRORS[code] ?? `Grund: ${code}`}`);
  } finally {
    echoes.delete(id);
  }
}

// ---------- Anmeldung ----------

type ProviderAnswer = { error?: string; error_description?: string; error_codes?: number[]; reason?: string };

/** Fragt den Anbieter mit einem erfundenen Code. Die Zugangsdaten der App prüft er dabei, angemeldet wird niemand. */
async function askProvider(url: string, params: Record<string, string>, headers?: Record<string, string>): Promise<ProviderAnswer> {
  const res = await fetch(url, { method: "POST", headers, body: new URLSearchParams(params), signal: AbortSignal.timeout(TIMEOUT_MS) });
  const answer = (await res.json().catch(() => null)) as ProviderAnswer | null;
  if (!answer) throw new Error(`${new URL(url).host} antwortet unerwartet (Status ${res.status})`);
  return answer;
}
const rejected = ({ error: code }: ProviderAnswer) => code === "invalid_client" || code === "unauthorized_client";
const callback = (provider: string) => `${appUrl()}/api/auth/callback/${provider}`;

async function google(): Promise<Result> {
  const { AUTH_GOOGLE_ID: id, AUTH_GOOGLE_SECRET: secret } = process.env;
  if (!id || !secret) return off("Nicht eingerichtet, die Anmeldung läuft über Microsoft");
  const redirect = callback("google");
  const answer = await askProvider("https://oauth2.googleapis.com/token", {
    grant_type: "authorization_code",
    code: "pruefung",
    client_id: id,
    client_secret: secret,
    redirect_uri: redirect,
  });
  if (rejected(answer)) return error(`Google lehnt AUTH_GOOGLE_ID oder AUTH_GOOGLE_SECRET ab: ${answer.error_description ?? answer.error}`);
  if (answer.error === "redirect_uri_mismatch") return error(`Bei Google fehlt diese autorisierte Weiterleitungs-URI: ${redirect}`);
  return ok(`Zugangsdaten stimmen. Autorisierte Weiterleitungs-URI bei Google: ${redirect}`);
}

const MICROSOFT_ERRORS: Record<number, string> = {
  7000215: "AUTH_MICROSOFT_ENTRA_ID_SECRET stimmt nicht. Gebraucht wird der Wert des Clientschlüssels, nicht seine ID.",
  7000222: "Der Clientschlüssel von Microsoft ist abgelaufen. Im Azure Portal einen neuen erstellen.",
  700016: "Diese AUTH_MICROSOFT_ENTRA_ID_ID kennt Microsoft nicht. Gebraucht wird die Anwendungs-ID aus dem Azure Portal.",
};

async function microsoft(): Promise<Result> {
  const { AUTH_MICROSOFT_ENTRA_ID_ID: id, AUTH_MICROSOFT_ENTRA_ID_SECRET: secret } = process.env;
  if (!id) return off("Nicht eingerichtet (optional)");
  if (!secret) return error("AUTH_MICROSOFT_ENTRA_ID_SECRET fehlt.");
  const answer = await askProvider(microsoftTokenUrl(), { grant_type: "client_credentials", scope: "https://graph.microsoft.com/.default", client_id: id, client_secret: secret });
  if (rejected(answer)) {
    const known = answer.error_codes?.map((code) => MICROSOFT_ERRORS[code]).find(Boolean);
    return error(known ?? `Microsoft lehnt die Zugangsdaten ab: ${answer.error_description?.split(" Trace ID")[0] ?? answer.error}`);
  }
  return ok(`Zugangsdaten stimmen. Umleitungs-URI im Azure Portal: ${callback("microsoft-entra-id")}`);
}

function newAccounts(): Result {
  const list = signupList();
  if (!list.length) return hint("Jede Person mit passendem Konto kann hier eine Organisation anlegen. Soll nur die eigene Firma das dürfen: SIGNUP_ALLOWED=firma.de");
  const microsoftHint = process.env.AUTH_MICROSOFT_ENTRA_ID_ID && !ownTenantOnly();
  if (microsoftHint) return hint(`Nur ${list.join(", ")}. Für Microsoft-Konten gilt das erst mit der eigenen Mandanten-ID in AUTH_MICROSOFT_ENTRA_ID_ISSUER, bis dahin kommen sie nur mit Einladung hinein.`);
  return ok(`Eigene Organisationen dürfen anlegen: ${list.join(", ")}. Alle anderen brauchen eine Einladung.`);
}

async function operators(): Promise<Result> {
  const list = operatorList();
  if (!list.length) return off("Niemand eingetragen. Mit OPERATOR_EMAILS=ich@firma.de zeigt das Dashboard dieser Person die Seite „Betrieb“.");
  const unproven = await db.user.count({ where: { emailVerified: null, OR: list.map((email) => ({ email: { equals: email, mode: "insensitive" as const } })) } });
  if (unproven) return hint("Wer sich mit Microsoft anmeldet, sieht die Seite „Betrieb“ erst, wenn in AUTH_MICROSOFT_ENTRA_ID_ISSUER die eigene Mandanten-ID steht. Vorher ist nicht bewiesen, dass die Adresse stimmt.");
  return ok(`Die Seite „Betrieb“ sehen: ${list.join(", ")}`);
}

// ---------- Mail, Assistent, Zoom ----------

export async function mail(testMail?: string): Promise<Result> {
  if (!mailEnabled()) return off("Nicht eingerichtet, Mails stehen nur im Protokoll");
  const server = `${process.env.SMTP_HOST}:${process.env.SMTP_PORT || 587}`;
  try {
    await testMailServer();
    if (!testMail) return ok(`Anmeldung bei ${server} klappt. Test-Mail schicken: node pruefen.mjs --mail ich@firma.de`);
    await sendMail(testMail, "Test von Kalenderbuchung", "Der Mailversand funktioniert. Diese Nachricht kommt aus der Einrichtungsprüfung.");
    return ok(`Test-Mail an ${testMail} ist unterwegs. Liegt sie im Spam, fehlen für die Absender-Domain noch SPF und DKIM.`);
  } catch (err) {
    const { code, response, message } = err as { code?: string; response?: string; message?: string };
    const answer = response ?? message ?? code;
    if (code === "EAUTH") return error(`${server} lehnt SMTP_USER oder SMTP_PASSWORD ab: ${answer}`);
    if (code === "EENVELOPE") return error(`${server} nimmt Absender (MAIL_FROM) oder Empfänger nicht an: ${answer}`);
    if (code === "EDNS") return error(`Den Mailserver ${process.env.SMTP_HOST} gibt es nicht. SMTP_HOST prüfen.`);
    return error(`Keine Verbindung zu ${server}: ${answer}. Üblich sind Port 587 oder 465, Port 25 sperren viele Anbieter.`);
  }
}

async function assistant(): Promise<Result> {
  if (!negotiationAvailable()) return off("Nicht eingerichtet (optional). Dafür ANTHROPIC_API_KEY setzen.");
  try {
    // Eine echte Anfrage, die weniger als einen Hundertstel Cent kostet. Nur so zeigt sich fehlendes Guthaben.
    await new Anthropic({ maxRetries: 0, timeout: TIMEOUT_MS }).messages.create({ model: NEGOTIATION_MODEL, max_tokens: 1, messages: [{ role: "user", content: "Hallo" }] });
    return ok(`${NEGOTIATION_MODEL} antwortet`);
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) return error("Anthropic lehnt ANTHROPIC_API_KEY ab. Den Schlüssel aus der Claude Console neu kopieren.");
    if (err instanceof Anthropic.NotFoundError) return error(`Das Modell ${NEGOTIATION_MODEL} gibt es nicht oder nicht für diesen Zugang. NEGOTIATION_MODEL prüfen oder leer lassen.`);
    const answer = err instanceof Anthropic.APIError ? (err.error as { error?: { message?: string } } | undefined)?.error?.message : undefined;
    return error(`Der KI-Dienst antwortet mit einem Fehler: ${answer ?? reason(err)}`);
  }
}

async function zoom(): Promise<Result> {
  if (!zoomEnabled()) return off("Nicht eingerichtet (optional)");
  const redirect = zoomRedirectUri(appUrl());
  const answer = await askProvider(ZOOM_TOKEN_URL, { grant_type: "authorization_code", code: "pruefung", redirect_uri: redirect }, { Authorization: zoomBasicAuth() });
  if (rejected(answer)) return error(`Zoom lehnt ZOOM_CLIENT_ID oder ZOOM_CLIENT_SECRET ab: ${answer.reason ?? answer.error}`);
  return ok(`Zugangsdaten stimmen. OAuth-Weiterleitung bei Zoom: ${redirect}`);
}

// ---------- Laufender Betrieb ----------

const LATE_MS = 10 * 60_000;
const HOUR_MS = 60 * 60_000;

async function background(): Promise<Result> {
  const [late, failed] = await Promise.all([
    db.job.count({ where: { failedAt: null, runAt: { lt: new Date(Date.now() - LATE_MS) } } }),
    db.job.count({ where: { failedAt: { not: null } } }),
  ]);
  if (late) return error(`${late} Nachrichten warten seit mehr als zehn Minuten. Der Minutentakt läuft nicht, den Grund zeigt: docker compose logs app`);
  if (failed) return hint(`${failed} Nachrichten kamen trotz mehrerer Versuche nicht an. Inhaber und Admins sehen sie im Dashboard in der Übersicht.`);
  return ok("Erinnerungen und Wiederholungen laufen");
}

/** Der Container „backup“ aus docker-compose.yml legt hier jeden Tag eine Datei ab */
async function backups(): Promise<Result> {
  const folder = process.env.BACKUP_DIR;
  if (!folder) return off("Hier nicht prüfbar. Bei docker compose sichert der Container „backup“ jeden Tag nach ./backups.");
  const files = (await readdir(folder)).filter((file) => file.endsWith(".dump"));
  const times = await Promise.all(files.map(async (file) => (await stat(join(folder, file))).mtimeMs));
  const hours = Math.round((Date.now() - Math.max(0, ...times)) / HOUR_MS);
  if (!files.length) return error("Noch keine Sicherung vorhanden. Den Grund zeigt: docker compose logs backup");
  if (hours > 26) return error(`Die letzte Sicherung ist ${hours} Stunden alt. Den Grund zeigt: docker compose logs backup`);
  return ok(`Letzte Sicherung vor ${hours === 1 ? "einer Stunde" : hours ? `${hours} Stunden` : "weniger als einer Stunde"}. Den Ordner backups regelmäßig auf einen anderen Rechner kopieren.`);
}

function imprint(): Result {
  const missing = ["IMPRINT_URL", "PRIVACY_URL"].filter((name) => !process.env[name]);
  if (missing.length) return hint(`${missing.join(" und ")} ${missing.length === 1 ? "fehlt" : "fehlen"} noch. Startseite und Anmeldung verlinken damit Impressum und Datenschutzerklärung, geschäftliche Webseiten brauchen beides.`);
  return ok("Impressum und Datenschutzerklärung sind verlinkt");
}
