import type { ZoomConnection } from "@prisma/client";
import { appUrl } from "@/lib/appUrl";
import { db } from "@/lib/db";
import { writePerson } from "@/lib/personalMail";
import { retryAfterMs, withPatience } from "@/lib/secondTry";
import { encryptSecret, readableSecret } from "@/lib/security/crypto";
import { both } from "@/lib/texts/team";

/**
 * Zoom über OAuth (Zoom Marketplace, "General App", user-managed).
 * Jeder Gastgeber verbindet sein Zoom-Konto einmal im Dashboard; danach legt die
 * App pro Buchung ein Zoom-Meeting an und löscht es bei Absage wieder.
 */
const API = "https://api.zoom.us/v2";
const OAUTH = "https://zoom.us/oauth";
export const ZOOM_TOKEN_URL = `${OAUTH}/token`;

export const zoomEnabled = () => !!process.env.ZOOM_CLIENT_ID && !!process.env.ZOOM_CLIENT_SECRET;

export const zoomBasicAuth = () =>
  "Basic " + Buffer.from(`${process.env.ZOOM_CLIENT_ID}:${process.env.ZOOM_CLIENT_SECRET}`).toString("base64");

export function zoomRedirectUri(base: string) {
  return `${base}/api/integrations/zoom/callback`;
}

export function zoomAuthorizeUrl(base: string, state: string) {
  const q = new URLSearchParams({
    response_type: "code",
    client_id: process.env.ZOOM_CLIENT_ID ?? "",
    redirect_uri: zoomRedirectUri(base),
    state,
  });
  return `${OAUTH}/authorize?${q}`;
}

type TokenResponse = { access_token: string; refresh_token: string; expires_in: number };

/** Zoom nimmt dieses Erneuerungs-Token nicht mehr an */
class TokenRefused extends Error {}

async function tokenRequest(params: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(ZOOM_TOKEN_URL, {
    method: "POST",
    headers: { Authorization: zoomBasicAuth(), "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(10_000),
  });
  const json = (await res.json().catch(() => ({}))) as Partial<TokenResponse> & { reason?: string; error?: string };
  if (!res.ok || !json.access_token || !json.refresh_token) {
    const message = `Zoom-Anmeldung fehlgeschlagen: ${json.reason ?? json.error ?? res.status}`;
    throw json.error === "invalid_grant" || /invalid token/i.test(json.reason ?? "") ? new TokenRefused(message) : new Error(message);
  }
  return json as TokenResponse;
}

const stored = (t: TokenResponse) => ({
  accessToken: encryptSecret(t.access_token),
  refreshToken: encryptSecret(t.refresh_token),
  expiresAt: new Date(Date.now() + t.expires_in * 1000),
});

/** OAuth-Callback: Code gegen Tokens tauschen und Verbindung speichern. */
export async function connectZoom(userId: string, code: string, base: string) {
  const t = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: zoomRedirectUri(base) });
  const me = await fetch(`${API}/users/me`, {
    headers: { Authorization: `Bearer ${t.access_token}` },
    signal: AbortSignal.timeout(10_000),
  }).then(
    (r) => r.json() as Promise<{ id?: string; email?: string }>,
  );
  const data = { zoomUserId: me.id ?? "me", email: me.email ?? null, ...stored(t) };
  return db.zoomConnection.upsert({ where: { userId }, create: { userId, ...data }, update: data });
}

export class ZoomNotConnected extends Error {
  /** Eindeutig abgelehnt, noch einmal fragen hilft nicht */
  readonly status = 401;
  constructor() {
    super("Zoom ist für diesen Gastgeber nicht verbunden");
  }
}

/** Laufende Erneuerungen. Zoom nimmt jedes Erneuerungs-Token nur einmal an, gleichzeitige Buchungen teilen sich deshalb eine. */
const renewals = new Map<string, Promise<string>>();

/** Das gespeicherte Token, solange es noch gilt */
const current = (conn: ZoomConnection | null) => (conn && conn.expiresAt.getTime() > Date.now() + 60_000 ? readableSecret(conn.accessToken) : null);

/** `refused`: Dieses Token hat Zoom gerade abgelehnt, obwohl es noch gelten müsste */
async function accessToken(userId: string, refused?: string): Promise<string> {
  const conn = await db.zoomConnection.findUnique({ where: { userId } });
  if (!conn) throw new ZoomNotConnected();
  const token = current(conn);
  if (token && token !== refused) return token;
  let renewal = renewals.get(userId);
  if (!renewal) {
    renewal = renew(conn).finally(() => renewals.delete(userId));
    renewals.set(userId, renewal);
  }
  return renewal;
}

async function renew({ userId, refreshToken }: ZoomConnection): Promise<string> {
  // Hat inzwischen ein anderer Vorgang erneuert oder die Person neu verbunden, bleibt der neuere Stand
  const where = { userId, refreshToken };
  try {
    const old = readableSecret(refreshToken);
    if (!old) throw new TokenRefused("Mit einem anderen ENCRYPTION_KEY gespeichert");
    const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: old });
    await db.zoomConnection.updateMany({ where, data: stored(t) });
    return t.access_token;
  } catch (err) {
    if (!(err instanceof TokenRefused)) throw err;
    const { count } = await db.zoomConnection.deleteMany({ where });
    if (count) {
      console.warn(`[zoom] Die Verbindung von ${userId} gilt nicht mehr:`, err.message);
      await tellExpired(userId);
    }
    const newer = current(await db.zoomConnection.findUnique({ where: { userId } }));
    if (newer) return newer;
    throw new ZoomNotConnected();
  }
}

/** Zoom vergisst eine Anmeldung nach 90 Tagen ohne Erneuerung. Wer sich nur selten über Zoom trifft, soll trotzdem verbunden bleiben. */
const IDLE_MS = 30 * 86_400_000;

export async function keepZoomConnected(now = new Date()) {
  if (!zoomEnabled()) return;
  const idle = await db.zoomConnection.findMany({ where: { expiresAt: { lt: new Date(now.getTime() - IDLE_MS) } }, select: { userId: true } });
  for (const { userId } of idle) {
    await accessToken(userId).catch((err) => {
      if (!(err instanceof ZoomNotConnected)) console.warn(`[zoom] Verbindung von ${userId} nicht erneuert:`, err);
    });
  }
}

const BOOKINGS_GO_ON = both("Kunden können dich weiter buchen, aber ohne neues Zoom-Meeting. Steht im Meeting-Typ ein fester Link, gilt der. Sonst schick den Link bitte selbst", "Customers can still book you, but without a new Zoom meeting. If the meeting type has a fixed link, that is used. Otherwise, please send the link yourself");

const tellExpired = (userId: string) =>
  writePerson(userId, (t) => ({
    subject: t("Bitte prüfen: Zoom ist nicht mehr verbunden", "Please check: Zoom is no longer connected"),
    title: t("Zoom ist nicht mehr verbunden", "Zoom is no longer connected"),
    paragraphs: [
      t("Zoom nimmt die gespeicherte Anmeldung nicht mehr an, zum Beispiel weil der Zugriff dort entzogen wurde.", "Zoom no longer accepts the stored sign-in, for example because access was revoked there."),
      t(`${t(BOOKINGS_GO_ON)}, bis du Zoom neu verbunden hast.`, `${t(BOOKINGS_GO_ON)} until you have reconnected Zoom.`),
    ],
    action: { label: t("Zoom neu verbinden", "Reconnect Zoom"), href: `${appUrl()}/dashboard/integrationen` },
  }));

type ZoomError = { status?: number; reason?: string; retryAfterMs?: number };
const HOUR = 3_600_000;
const told = new Map<string, number>();

/** Zoom hat für einen Termin kein Meeting angelegt. Die Person erfährt das höchstens einmal pro Stunde, auch wenn es mehrere Termine trifft. */
export async function tellZoomFailed(userId: string, err: unknown) {
  if (err instanceof ZoomNotConnected) return; // Davon weiß sie schon
  console.error(`[zoom] Kein Meeting für ${userId} angelegt:`, err);
  if (Date.now() - (told.get(userId) ?? 0) < HOUR) return;
  told.set(userId, Date.now());
  await writePerson(userId, (t) => ({
    subject: t("Bitte prüfen: Zoom-Link fehlt", "Please check: Zoom link missing"),
    title: t("Zoom legt gerade keine Meetings an", "Zoom is not creating meetings at the moment"),
    paragraphs: [t("Für einen neuen Termin mit dir ist kein Zoom-Meeting entstanden.", "No Zoom meeting was created for a new appointment with you."), `${t(BOOKINGS_GO_ON)}.`],
    facts: [{ label: t("Zoom meldet", "Zoom reports"), value: (err as ZoomError).reason || t("keine Antwort", "no answer") }],
    action: { label: t("Buchungen ansehen", "View bookings"), href: `${appUrl()}/dashboard/bookings` },
  }));
}

/** Fragt Zoom im Namen dieser Person. Kommen gerade zu viele Anfragen, versucht sie es noch einmal. */
function request<T>(userId: string, method: "POST" | "DELETE", path: string, body?: object): Promise<T> {
  return withPatience(() => ask<T>(userId, method, path, body), {
    repeatable: method !== "POST",
    setback: (err) => ({ throttled: (err as ZoomError).status === 429, retryAfterMs: (err as ZoomError).retryAfterMs }),
  });
}

async function ask<T>(userId: string, method: string, path: string, body?: object): Promise<T> {
  const send = (token: string) =>
    fetch(`${API}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
  const token = await accessToken(userId);
  let res = await send(token);
  // Wer den Zugriff bei Zoom entzieht, macht auch ein noch nicht abgelaufenes Token ungültig
  if (res.status === 401) res = await send(await accessToken(userId, token));
  const json = await res.json().catch(() => ({}));
  if (res.ok) return json as T;
  const error: ZoomError = { status: res.status, reason: json.message, retryAfterMs: retryAfterMs(res.headers.get("Retry-After")) };
  throw Object.assign(new Error(`Zoom ${method} ${path}: ${json.message ?? res.status}`), error);
}

export async function hasZoom(userId: string) {
  return !!(await db.zoomConnection.findUnique({ where: { userId }, select: { id: true } }));
}

/** Legt ein Zoom-Meeting an und liefert ID und Teilnahmelink. */
export async function createZoomMeeting(
  userId: string,
  input: { topic: string; start: Date; durationMin: number; timeZone: string; agenda?: string },
) {
  const made = await request<{ id?: number | string; join_url?: string }>(userId, "POST", "/users/me/meetings", {
    topic: input.topic.slice(0, 200),
    type: 2, // geplantes Meeting
    start_time: input.start.toISOString().replace(/\.\d{3}Z$/, "Z"),
    duration: input.durationMin,
    timezone: input.timeZone,
    agenda: input.agenda?.slice(0, 2000),
    settings: { join_before_host: false, waiting_room: true },
  });
  if (!made.id || !made.join_url) throw new Error("Zoom hat keinen Link geschickt");
  return { meetingId: String(made.id), joinUrl: made.join_url };
}

export async function deleteZoomMeeting(userId: string, meetingId: string) {
  try {
    await request(userId, "DELETE", `/meetings/${encodeURIComponent(meetingId)}?schedule_for_reminder=false`);
  } catch (err) {
    // Schon gelöscht
    if ((err as ZoomError).status !== 404) throw err;
  }
}

export async function disconnectZoom(userId: string) {
  const conn = await db.zoomConnection.findUnique({ where: { userId } });
  if (!conn) return;
  // Token bei Zoom widerrufen (Fehler ignorieren, lokal wird trotzdem getrennt)
  const token = readableSecret(conn.refreshToken);
  if (token) {
    await fetch(`${OAUTH}/revoke`, {
      method: "POST",
      headers: { Authorization: zoomBasicAuth(), "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => {});
  }
  await db.zoomConnection.deleteMany({ where: { userId } });
}
