import type { ZoomConnection } from "@prisma/client";
import { appUrl } from "@/lib/appUrl";
import { db } from "@/lib/db";
import { writePerson } from "@/lib/personalMail";
import { encryptSecret, readableSecret } from "@/lib/security/crypto";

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

const tellExpired = (userId: string) =>
  writePerson(userId, {
    subject: "Bitte prüfen: Zoom ist nicht mehr verbunden",
    title: "Zoom ist nicht mehr verbunden",
    paragraphs: [
      "Zoom nimmt die gespeicherte Anmeldung nicht mehr an, zum Beispiel weil der Zugriff dort entzogen wurde.",
      "Kunden können dich weiter buchen, aber ohne neues Zoom-Meeting. Steht im Meeting-Typ ein fester Link, gilt der. Sonst schick den Link bitte selbst, bis du Zoom neu verbunden hast.",
    ],
    action: { label: "Zoom neu verbinden", href: `${appUrl()}/dashboard/integrationen` },
  });

async function request(userId: string, path: string, init: RequestInit): Promise<Response> {
  const send = (token: string) =>
    fetch(`${API}${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(10_000) });
  const token = await accessToken(userId);
  const res = await send(token);
  // Wer den Zugriff bei Zoom entzieht, macht auch ein noch nicht abgelaufenes Token ungültig
  return res.status === 401 ? send(await accessToken(userId, token)) : res;
}

export async function hasZoom(userId: string) {
  return !!(await db.zoomConnection.findUnique({ where: { userId }, select: { id: true } }));
}

/** Legt ein Zoom-Meeting an und liefert ID und Teilnahmelink. */
export async function createZoomMeeting(
  userId: string,
  input: { topic: string; start: Date; durationMin: number; timeZone: string; agenda?: string },
) {
  const res = await request(userId, "/users/me/meetings", {
    method: "POST",
    body: JSON.stringify({
      topic: input.topic.slice(0, 200),
      type: 2, // geplantes Meeting
      start_time: input.start.toISOString().replace(/\.\d{3}Z$/, "Z"),
      duration: input.durationMin,
      timezone: input.timeZone,
      agenda: input.agenda?.slice(0, 2000),
      settings: { join_before_host: false, waiting_room: true },
    }),
  });
  const json = (await res.json().catch(() => ({}))) as { id?: number | string; join_url?: string; message?: string };
  if (!res.ok || !json.id || !json.join_url) throw new Error(`Zoom-Meeting konnte nicht angelegt werden: ${json.message ?? res.status}`);
  return { meetingId: String(json.id), joinUrl: json.join_url };
}

export async function deleteZoomMeeting(userId: string, meetingId: string) {
  const res = await request(userId, `/meetings/${encodeURIComponent(meetingId)}?schedule_for_reminder=false`, { method: "DELETE" });
  // 404: schon gelöscht
  if (!res.ok && res.status !== 404) throw new Error(`Zoom-Meeting konnte nicht gelöscht werden: ${res.status}`);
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
