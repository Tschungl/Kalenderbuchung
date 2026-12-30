import { createHash, randomBytes } from "crypto";
import { db } from "@/lib/db";
import { both } from "@/lib/texts/team";

export function hashKey(key: string) {
  return createHash("sha256").update(key).digest("hex");
}

/** Neuer Schlüssel; der Klartext wird nur einmal zurückgegeben. */
export function generateApiKey() {
  const key = `kb_${randomBytes(24).toString("base64url")}`;
  return { key, prefix: key.slice(0, 9), hash: hashKey(key) };
}

/** Wie viele Tage ein Schlüssel gelten kann. Ohne Angabe gilt er, bis ihn jemand widerruft. */
export const KEY_LIFETIMES = { "30": both("30 Tage", "30 days"), "90": both("90 Tage", "90 days"), "365": both("1 Jahr", "1 year") };

export const isExpired = (key: { expiresAt: Date | null }, now = Date.now()) => !!key.expiresAt && key.expiresAt.getTime() <= now;

/** Prüft "Authorization: Bearer kb_..." und liefert die Organisation und was der Schlüssel darf, oder null. */
export async function authenticateApiKey(req: Request) {
  const header = req.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(kb_[A-Za-z0-9_-]+)$/.exec(header.trim());
  if (!match) return null;
  const apiKey = await db.apiKey.findUnique({ where: { hash: hashKey(match[1]) }, include: { organization: true } });
  if (!apiKey) return null;
  if (isExpired(apiKey)) return { org: apiKey.organization, readOnly: apiKey.readOnly, expired: true };
  // lastUsedAt höchstens minütlich schreiben
  if (!apiKey.lastUsedAt || Date.now() - apiKey.lastUsedAt.getTime() > 60_000) {
    await db.apiKey.update({ where: { id: apiKey.id }, data: { lastUsedAt: new Date() } }).catch(() => {});
  }
  return { org: apiKey.organization, readOnly: apiKey.readOnly, expired: false };
}
