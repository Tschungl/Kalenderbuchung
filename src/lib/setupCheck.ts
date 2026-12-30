import { createHmac, randomUUID } from "node:crypto";
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { appUrl } from "@/lib/appUrl";
import { db } from "@/lib/db";
import { environmentFindings, isLocal, type Finding } from "@/lib/environment";
import { UserError } from "@/lib/formAction";
import { mailEnabled, sendMail, testMailServer } from "@/lib/mail";
import { microsoftTokenUrl } from "@/lib/microsoft";
import { NEGOTIATION_MODEL, negotiationAvailable } from "@/lib/negotiation/agent";
import { operatorList } from "@/lib/operator";
import { readableSecret } from "@/lib/security/crypto";
import { clientIp, normalizeIp } from "@/lib/security/http";
import { ownTenantOnly, signupList } from "@/lib/signup";
import { both, teamTexts, type Both, type T } from "@/lib/texts/team";
import { ZOOM_TOKEN_URL, zoomBasicAuth, zoomEnabled, zoomRedirectUri } from "@/lib/zoom";

/**
 * Prüft vor dem Livegang, ob alles eingerichtet ist und wirklich funktioniert: Datenbank, Adresse, Anmeldung, Mails,
 * KI-Assistent und Hintergrundarbeit. Aufruf im Terminal: docker compose exec app node pruefen.mjs
 * oder im Dashboard unter „Betrieb“ (siehe src/lib/operator.ts).
 *
 * Jede Zeile sagt in Klartext, was zu tun ist. Zugangsdaten stehen nie im Ergebnis.
 */
export type State = "ok" | "hint" | "error" | "off";
export type Check = { name: Both; state: State; text: Both };

const TIMEOUT_MS = 15_000;
const ok = (text: Both) => ({ state: "ok" as const, text });
const hint = (text: Both) => ({ state: "hint" as const, text });
const error = (text: Both) => ({ state: "error" as const, text });
const off = (text: Both) => ({ state: "off" as const, text });
type Result = Omit<Check, "name">;

/** Weist den Aufruf aus dem Terminal aus. Wer AUTH_SECRET kennt, darf prüfen. pruefen.mjs rechnet genauso. */
export const setupToken = () => createHmac("sha256", process.env.AUTH_SECRET ?? "").update("einrichtung").digest("hex");

/** Diese Prüfungen fragen andere Server und dauern deshalb ein paar Sekunden */
const REMOTE = ["Adresse", "Google", "Microsoft", "E-Mail", "KI-Assistent", "Zoom"];

/** `remote: false` lässt weg, wofür andere Server antworten müssen */
export async function checkSetup({ testMail, remote = true }: { testMail?: string; remote?: boolean } = {}): Promise<Check[]> {
  const findings = environmentFindings();
  const wrong = (area: Finding["area"]) => joined(findings.filter((f) => f.area === area).map((f) => f.text));
  /** Was schon an den Einstellungen nicht stimmt, muss niemand mehr ausprobieren */
  const unless = (problem: Both | null, check: () => Promise<Result> | Result) => (problem ? error(problem) : check());

  const checks: [name: Both, check: () => Promise<Result> | Result][] = [
    [both("Datenbank", "Database"), () => unless(wrong("database"), database)],
    [both("Schlüssel", "Keys"), () => unless(wrong("secrets"), secrets)],
    [both("Adresse", "Address"), () => unless(wrong("address"), address)],
    [both("Google", "Google"), () => unless(wrong("signIn"), google)],
    [both("Microsoft", "Microsoft"), microsoft],
    [both("Neue Konten", "New accounts"), newAccounts],
    [both("Betreiber", "Operators"), operators],
    [both("Kalender", "Calendar"), () => unless(wrong("calendar"), () => ok(both("Echte Kalender, kein Demo-Modus", "Real calendars, no demo mode")))],
    [both("E-Mail", "Email"), () => unless(wrong("mail"), () => mail(testMail))],
    [both("KI-Assistent", "AI assistant"), assistant],
    [both("Zoom", "Zoom"), zoom],
    [both("Hintergrund", "Background"), () => unless(wrong("background"), background)],
    [both("Datensicherung", "Backups"), backups],
    [both("Impressum", "Legal notice"), imprint],
  ];
  return Promise.all(
    checks.filter(([name]) => remote || !REMOTE.includes(name.de)).map(async ([name, check]) => {
      try {
        return { name, ...(await check()) };
      } catch (err) {
        return { name, ...error(both(`Prüfung fehlgeschlagen: ${reason(err).de}`, `Check failed: ${reason(err).en}`)) };
      }
    }),
  );
}

const joined = (texts: Both[]): Both | null => (texts.length ? both(texts.map((f) => f.de).join(" "), texts.map((f) => f.en).join(" ")) : null);

const NO_ANSWER = both("keine Antwort", "no answer");
/** Der eigentliche Grund steckt bei fetch oft eine Ebene tiefer */
function reason(err: unknown): Both {
  if (err instanceof UserError) return err.both;
  const { cause, message, name } = err as Error & { cause?: { code?: string; message?: string } };
  if (name === "TimeoutError") return NO_ANSWER;
  const text = cause?.code ?? cause?.message ?? message ?? String(err);
  return both(text, text);
}

// ---------- Datenbank und Schlüssel ----------

async function database(): Promise<Result> {
  const [{ now, unfinished }] = await db.$queryRaw<{ now: Date; unfinished: number }[]>`
    SELECT now() AS now, (SELECT count(*)::int FROM "_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL) AS unfinished`;
  if (unfinished) return error(both("Eine Umstellung der Datenbank ist abgebrochen. Den Grund zeigt: docker compose logs app", "A database migration was interrupted. To see why, run: docker compose logs app"));
  const seconds = Math.round(Math.abs(Date.now() - now.getTime()) / 1000);
  if (seconds > 30) return error(both(`Die Uhren von App und Datenbank gehen ${seconds} Sekunden auseinander. Erinnerungen kämen zur falschen Zeit.`, `The clocks of the app and the database are ${seconds} seconds apart. Reminders would arrive at the wrong time.`));
  return ok(both("Antwortet, alle Umstellungen sind eingespielt", "Responding, all migrations have been applied"));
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
    return error(both("Gespeicherte Kalender-Zugänge lassen sich nicht mehr lesen, weil sich ENCRYPTION_KEY oder AUTH_SECRET geändert hat. Den alten Wert wieder eintragen, sonst müssen sich alle neu anmelden.", "Stored calendar credentials can no longer be read because ENCRYPTION_KEY or AUTH_SECRET has changed. Restore the old value, otherwise everyone has to sign in again."));
  }
  if (!process.env.ENCRYPTION_KEY && people === 0) {
    return hint(both("Am besten jetzt noch einen eigenen ENCRYPTION_KEY setzen (openssl rand -base64 32). Nach der ersten Anmeldung lässt er sich nicht mehr ohne Weiteres ändern.", "It is best to set a separate ENCRYPTION_KEY now (openssl rand -base64 32). After the first sign-in, it can no longer be changed easily."));
  }
  return ok(both("Zugänge zu Kalendern werden verschlüsselt gespeichert", "Calendar credentials are stored encrypted"));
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

const CONNECTION_ERRORS: Record<string, Both> = {
  ENOTFOUND: both("Zu dieser Domain gibt es keinen DNS-Eintrag. Beim Domain-Anbieter einen A-Eintrag auf die IP-Adresse des Servers anlegen.", "There is no DNS record for this domain. Create an A record pointing to the server’s IP address with your domain provider."),
  EAI_AGAIN: both("Der Server kann keine Domains auflösen. DNS-Einstellungen des Servers prüfen.", "The server can’t resolve domains. Check the server’s DNS settings."),
  ECONNREFUSED: both("Dort antwortet niemand. Läuft der Reverse Proxy, und ist Port 443 offen?", "No one is answering there. Is the reverse proxy running, and is port 443 open?"),
  CERT_HAS_EXPIRED: both("Das HTTPS-Zertifikat ist abgelaufen.", "The HTTPS certificate has expired."),
  ERR_TLS_CERT_ALTNAME_INVALID: both("Das HTTPS-Zertifikat gehört zu einer anderen Domain.", "The HTTPS certificate belongs to another domain."),
  DEPTH_ZERO_SELF_SIGNED_CERT: both("Das HTTPS-Zertifikat ist selbst erstellt, Browser zeigen eine Warnung. Holt der Reverse Proxy schon ein echtes?", "The HTTPS certificate is self-signed, so browsers show a warning. Is the reverse proxy already obtaining a real one?"),
  SELF_SIGNED_CERT_IN_CHAIN: both("Das HTTPS-Zertifikat ist selbst erstellt, Browser zeigen eine Warnung.", "The HTTPS certificate is self-signed, so browsers show a warning."),
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: both("Dem HTTPS-Zertifikat fehlt das Zwischenzertifikat.", "The HTTPS certificate is missing its intermediate certificate."),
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
    if (target) return error(both(`${url} leitet um auf ${target.split("?")[0]}. Kunden müssen die Buchungsseiten ohne Anmeldung davor erreichen.`, `${url} redirects to ${target.split("?")[0]}. Customers must be able to reach the booking pages without signing in first.`));
    const echo = (await res.json().catch(() => null)) as Echo | null;
    if (!res.ok || !echo?.visitor) return error(both(`Unter ${url} antwortet etwas anderes als diese App (Status ${res.status}). Der Reverse Proxy muss auf Port 3000 der App zeigen.`, `Something other than this app is answering at ${url} (status ${res.status}). The reverse proxy must point to port 3000 of the app.`));
    if (isLocal()) return ok(both(`Läuft unter ${url}, nur auf diesem Rechner`, `Running at ${url}, only on this computer`));
    if (echo.visitor === normalizeIp(MADE_UP_VISITOR)) {
      return error(both("Besucher können ihre Adresse fälschen und so den Schutz vor Massenanfragen umgehen. TRUSTED_PROXIES auf die Zahl der Reverse Proxys vor der App setzen, meist 1.", "Visitors can fake their address and so bypass the protection against mass requests. Set TRUSTED_PROXIES to the number of reverse proxies in front of the app, usually 1."));
    }
    if (echo.cloudflare && echo.visitor !== normalizeIp(echo.cloudflare)) {
      return hint(both("Erreichbar. Von Besuchern sieht die App aber nur die Adresse von Cloudflare, alle teilen sich ein Kontingent. TRUSTED_PROXIES=2 setzen und den eigenen Reverse Proxy die Adresse weiterreichen lassen.", "Reachable. However, the app only sees Cloudflare’s address for visitors, so they all share one quota. Set TRUSTED_PROXIES=2 and have your own reverse proxy pass on the address."));
    }
    return ok(both(`${url} ist von außen erreichbar, das Zertifikat ist gültig`, `${url} can be reached from outside, and the certificate is valid`));
  } catch (err) {
    const { de: code } = reason(err);
    // Viele Router lassen einen Server im eigenen Netz nicht an seine öffentliche Adresse
    if (code === NO_ANSWER.de || code === "ETIMEDOUT") return hint(both(`${url} antwortet dem Server selbst nicht. Das kann am Router liegen, deshalb bitte mit dem Handy ohne WLAN aufrufen.`, `${url} does not answer the server itself. This may be due to the router, so please open it on a phone without Wi-Fi.`));
    return error(both(`${url} ist nicht erreichbar. ${CONNECTION_ERRORS[code]?.de ?? `Grund: ${code}`}`, `${url} can’t be reached. ${CONNECTION_ERRORS[code]?.en ?? `Reason: ${code}`}`));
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
  if (!answer) throw new UserError(`${new URL(url).host} antwortet unerwartet (Status ${res.status})`, `${new URL(url).host} gave an unexpected answer (status ${res.status})`);
  return answer;
}
const rejected = ({ error: code }: ProviderAnswer) => code === "invalid_client" || code === "unauthorized_client";
const callback = (provider: string) => `${appUrl()}/api/auth/callback/${provider}`;

async function google(): Promise<Result> {
  const { AUTH_GOOGLE_ID: id, AUTH_GOOGLE_SECRET: secret } = process.env;
  if (!id || !secret) return off(both("Nicht eingerichtet, die Anmeldung läuft über Microsoft", "Not set up, sign-in uses Microsoft"));
  const redirect = callback("google");
  const answer = await askProvider("https://oauth2.googleapis.com/token", {
    grant_type: "authorization_code",
    code: "pruefung",
    client_id: id,
    client_secret: secret,
    redirect_uri: redirect,
  });
  if (rejected(answer)) return error(both(`Google lehnt AUTH_GOOGLE_ID oder AUTH_GOOGLE_SECRET ab: ${answer.error_description ?? answer.error}`, `Google rejects AUTH_GOOGLE_ID or AUTH_GOOGLE_SECRET: ${answer.error_description ?? answer.error}`));
  if (answer.error === "redirect_uri_mismatch") return error(both(`Bei Google fehlt diese autorisierte Weiterleitungs-URI: ${redirect}`, `This authorised redirect URI is missing at Google: ${redirect}`));
  return ok(both(`Zugangsdaten stimmen. Autorisierte Weiterleitungs-URI bei Google: ${redirect}`, `The credentials are correct. Authorised redirect URI at Google: ${redirect}`));
}

const MICROSOFT_ERRORS: Record<number, Both> = {
  7000215: both("AUTH_MICROSOFT_ENTRA_ID_SECRET stimmt nicht. Gebraucht wird der Wert des Clientschlüssels, nicht seine ID.", "AUTH_MICROSOFT_ENTRA_ID_SECRET is not correct. The value of the client secret is needed, not its ID."),
  7000222: both("Der Clientschlüssel von Microsoft ist abgelaufen. Im Azure Portal einen neuen erstellen.", "The Microsoft client secret has expired. Create a new one in the Azure portal."),
  700016: both("Diese AUTH_MICROSOFT_ENTRA_ID_ID kennt Microsoft nicht. Gebraucht wird die Anwendungs-ID aus dem Azure Portal.", "Microsoft does not recognise this AUTH_MICROSOFT_ENTRA_ID_ID. The application ID from the Azure portal is needed."),
};

async function microsoft(): Promise<Result> {
  const { AUTH_MICROSOFT_ENTRA_ID_ID: id, AUTH_MICROSOFT_ENTRA_ID_SECRET: secret } = process.env;
  if (!id) return off(both("Nicht eingerichtet (optional)", "Not set up (optional)"));
  if (!secret) return error(both("AUTH_MICROSOFT_ENTRA_ID_SECRET fehlt.", "AUTH_MICROSOFT_ENTRA_ID_SECRET is missing."));
  const answer = await askProvider(microsoftTokenUrl(), { grant_type: "client_credentials", scope: "https://graph.microsoft.com/.default", client_id: id, client_secret: secret });
  if (rejected(answer)) {
    const known = answer.error_codes?.map((code) => MICROSOFT_ERRORS[code]).find(Boolean);
    return error(known ?? both(`Microsoft lehnt die Zugangsdaten ab: ${answer.error_description?.split(" Trace ID")[0] ?? answer.error}`, `Microsoft rejects the credentials: ${answer.error_description?.split(" Trace ID")[0] ?? answer.error}`));
  }
  return ok(both(`Zugangsdaten stimmen. Umleitungs-URI im Azure Portal: ${callback("microsoft-entra-id")}`, `The credentials are correct. Redirect URI in the Azure portal: ${callback("microsoft-entra-id")}`));
}

function newAccounts(): Result {
  const list = signupList();
  if (!list.length) return hint(both("Jede Person mit passendem Konto kann hier eine Organisation anlegen. Soll nur die eigene Firma das dürfen: SIGNUP_ALLOWED=firma.de", "Anyone with a suitable account can create an organisation here. To allow only your own company: SIGNUP_ALLOWED=company.com"));
  const microsoftHint = process.env.AUTH_MICROSOFT_ENTRA_ID_ID && !ownTenantOnly();
  if (microsoftHint) return hint(both(`Nur ${list.join(", ")}. Für Microsoft-Konten gilt das erst mit der eigenen Mandanten-ID in AUTH_MICROSOFT_ENTRA_ID_ISSUER, bis dahin kommen sie nur mit Einladung hinein.`, `Only ${list.join(", ")}. For Microsoft accounts, this only applies once your own tenant ID is set in AUTH_MICROSOFT_ENTRA_ID_ISSUER. Until then, they can only join by invitation.`));
  return ok(both(`Eigene Organisationen dürfen anlegen: ${list.join(", ")}. Alle anderen brauchen eine Einladung.`, `Allowed to create their own organisations: ${list.join(", ")}. Everyone else needs an invitation.`));
}

async function operators(): Promise<Result> {
  const list = operatorList();
  if (!list.length) return off(both("Niemand eingetragen. Mit OPERATOR_EMAILS=ich@firma.de zeigt das Dashboard dieser Person die Seite „Betrieb“.", "No one is listed. With OPERATOR_EMAILS=me@company.com, the dashboard shows this person the “Operations” page."));
  const unproven = await db.user.count({ where: { emailVerified: null, OR: list.map((email) => ({ email: { equals: email, mode: "insensitive" as const } })) } });
  if (unproven) return hint(both("Wer sich mit Microsoft anmeldet, sieht die Seite „Betrieb“ erst, wenn in AUTH_MICROSOFT_ENTRA_ID_ISSUER die eigene Mandanten-ID steht. Vorher ist nicht bewiesen, dass die Adresse stimmt.", "Anyone signing in with Microsoft only sees the “Operations” page once your own tenant ID is set in AUTH_MICROSOFT_ENTRA_ID_ISSUER. Before that, there is no proof that the address is genuine."));
  return ok(both(`Die Seite „Betrieb“ sehen: ${list.join(", ")}`, `These people see the “Operations” page: ${list.join(", ")}`));
}

// ---------- Mail, Assistent, Zoom ----------

export async function mail(testMail?: string, t: T = teamTexts("DE")): Promise<Result> {
  if (!mailEnabled()) return off(both("Nicht eingerichtet, Mails stehen nur im Protokoll", "Not set up, emails only appear in the log"));
  const server = `${process.env.SMTP_HOST}:${process.env.SMTP_PORT || 587}`;
  try {
    await testMailServer();
    if (!testMail) return ok(both(`Anmeldung bei ${server} klappt. Test-Mail schicken: node pruefen.mjs --mail ich@firma.de`, `Signing in to ${server} works. To send a test email: node pruefen.mjs --mail me@company.com`));
    await sendMail(testMail, t("Test von Kalenderbuchung", "Test from Kalenderbuchung"), t("Der Mailversand funktioniert. Diese Nachricht kommt aus der Einrichtungsprüfung.", "Sending email works. This message comes from the setup check."));
    return ok(both(`Test-Mail an ${testMail} ist unterwegs. Liegt sie im Spam, fehlen für die Absender-Domain noch SPF und DKIM.`, `A test email to ${testMail} is on its way. If it lands in spam, SPF and DKIM are still missing for the sender’s domain.`));
  } catch (err) {
    const { code, response, message } = err as { code?: string; response?: string; message?: string };
    const answer = response ?? message ?? code;
    if (code === "EAUTH") return error(both(`${server} lehnt SMTP_USER oder SMTP_PASSWORD ab: ${answer}`, `${server} rejects SMTP_USER or SMTP_PASSWORD: ${answer}`));
    if (code === "EENVELOPE") return error(both(`${server} nimmt Absender (MAIL_FROM) oder Empfänger nicht an: ${answer}`, `${server} does not accept the sender (MAIL_FROM) or recipient: ${answer}`));
    if (code === "EDNS") return error(both(`Den Mailserver ${process.env.SMTP_HOST} gibt es nicht. SMTP_HOST prüfen.`, `The mail server ${process.env.SMTP_HOST} does not exist. Check SMTP_HOST.`));
    return error(both(`Keine Verbindung zu ${server}: ${answer}. Üblich sind Port 587 oder 465, Port 25 sperren viele Anbieter.`, `No connection to ${server}: ${answer}. Ports 587 or 465 are usual, and many providers block port 25.`));
  }
}

async function assistant(): Promise<Result> {
  if (!negotiationAvailable()) return off(both("Nicht eingerichtet (optional). Dafür ANTHROPIC_API_KEY setzen.", "Not set up (optional). To use it, set ANTHROPIC_API_KEY."));
  try {
    // Eine echte Anfrage, die weniger als einen Hundertstel Cent kostet. Nur so zeigt sich fehlendes Guthaben.
    await new Anthropic({ maxRetries: 0, timeout: TIMEOUT_MS }).messages.create({ model: NEGOTIATION_MODEL, max_tokens: 1, messages: [{ role: "user", content: "Hallo" }] });
    return ok(both(`${NEGOTIATION_MODEL} antwortet`, `${NEGOTIATION_MODEL} is responding`));
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) return error(both("Anthropic lehnt ANTHROPIC_API_KEY ab. Den Schlüssel aus der Claude Console neu kopieren.", "Anthropic rejects ANTHROPIC_API_KEY. Copy the key from the Claude Console again."));
    if (err instanceof Anthropic.NotFoundError) return error(both(`Das Modell ${NEGOTIATION_MODEL} gibt es nicht oder nicht für diesen Zugang. NEGOTIATION_MODEL prüfen oder leer lassen.`, `The model ${NEGOTIATION_MODEL} does not exist or is not available for this account. Check NEGOTIATION_MODEL or leave it empty.`));
    const answer = err instanceof Anthropic.APIError ? (err.error as { error?: { message?: string } } | undefined)?.error?.message : undefined;
    return error(both(`Der KI-Dienst antwortet mit einem Fehler: ${answer ?? reason(err).de}`, `The AI service returned an error: ${answer ?? reason(err).en}`));
  }
}

async function zoom(): Promise<Result> {
  if (!zoomEnabled()) return off(both("Nicht eingerichtet (optional)", "Not set up (optional)"));
  const redirect = zoomRedirectUri(appUrl());
  const answer = await askProvider(ZOOM_TOKEN_URL, { grant_type: "authorization_code", code: "pruefung", redirect_uri: redirect }, { Authorization: zoomBasicAuth() });
  if (rejected(answer)) return error(both(`Zoom lehnt ZOOM_CLIENT_ID oder ZOOM_CLIENT_SECRET ab: ${answer.reason ?? answer.error}`, `Zoom rejects ZOOM_CLIENT_ID or ZOOM_CLIENT_SECRET: ${answer.reason ?? answer.error}`));
  return ok(both(`Zugangsdaten stimmen. OAuth-Weiterleitung bei Zoom: ${redirect}`, `The credentials are correct. OAuth redirect at Zoom: ${redirect}`));
}

// ---------- Laufender Betrieb ----------

const LATE_MS = 10 * 60_000;
const HOUR_MS = 60 * 60_000;

async function background(): Promise<Result> {
  const [late, failed] = await Promise.all([
    db.job.count({ where: { failedAt: null, runAt: { lt: new Date(Date.now() - LATE_MS) } } }),
    db.job.count({ where: { failedAt: { not: null } } }),
  ]);
  if (late) return error(both(`${late} Nachrichten warten seit mehr als zehn Minuten. Der Minutentakt läuft nicht, den Grund zeigt: docker compose logs app`, `${late} messages have been waiting for more than ten minutes. The background loop is not running. To see why, run: docker compose logs app`));
  if (failed) return hint(both(`${failed} Nachrichten kamen trotz mehrerer Versuche nicht an. Inhaber und Admins sehen sie im Dashboard in der Übersicht.`, `${failed} messages could not be delivered after several attempts. Owners and admins can see them in the dashboard overview.`));
  return ok(both("Erinnerungen und Wiederholungen laufen", "Reminders and retries are running"));
}

/** Der Container „backup“ aus docker-compose.yml legt hier jeden Tag eine Datei ab */
async function backups(): Promise<Result> {
  const folder = process.env.BACKUP_DIR;
  if (!folder) return off(both("Hier nicht prüfbar. Bei docker compose sichert der Container „backup“ jeden Tag nach ./backups.", "Can’t be checked here. With docker compose, the “backup” container saves to ./backups every day."));
  const files = (await readdir(folder)).filter((file) => file.endsWith(".dump"));
  const times = await Promise.all(files.map(async (file) => (await stat(join(folder, file))).mtimeMs));
  const hours = Math.round((Date.now() - Math.max(0, ...times)) / HOUR_MS);
  if (!files.length) return error(both("Noch keine Sicherung vorhanden. Den Grund zeigt: docker compose logs backup", "There is no backup yet. To see why, run: docker compose logs backup"));
  if (hours > 26) return error(both(`Die letzte Sicherung ist ${hours} Stunden alt. Den Grund zeigt: docker compose logs backup`, `The last backup is ${hours} hours old. To see why, run: docker compose logs backup`));
  return ok(both(`Letzte Sicherung vor ${hours === 1 ? "einer Stunde" : hours ? `${hours} Stunden` : "weniger als einer Stunde"}. Den Ordner backups regelmäßig auf einen anderen Rechner kopieren.`, `Last backup ${hours === 1 ? "one hour" : hours ? `${hours} hours` : "less than an hour"} ago. Copy the backups folder to another computer regularly.`));
}

function imprint(): Result {
  const missing = ["IMPRINT_URL", "PRIVACY_URL"].filter((name) => !process.env[name]);
  if (missing.length) return hint(both(`${missing.join(" und ")} ${missing.length === 1 ? "fehlt" : "fehlen"} noch. Startseite und Anmeldung verlinken damit Impressum und Datenschutzerklärung, geschäftliche Webseiten brauchen beides.`, `${missing.join(" and ")} ${missing.length === 1 ? "is" : "are"} still missing. The home page and sign-in page use them to link to the legal notice and privacy policy. Business websites need both.`));
  return ok(both("Impressum und Datenschutzerklärung sind verlinkt", "The legal notice and privacy policy are linked"));
}
