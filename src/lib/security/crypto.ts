import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";

/** Vergleicht zwei Geheimnisse, ohne über die Antwortzeit etwas zu verraten. */
export function safeEqual(a: string, b: string) {
  const hash = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(hash(a), hash(b));
}

/**
 * Verschlüsselung für Zugangsschlüssel in der Datenbank (Google-, Microsoft- und Zoom-Tokens,
 * Webhook-Geheimnisse). Wer nur die Datenbank oder eine Sicherung davon in die Hände bekommt,
 * kann damit keine fremden Kalender öffnen.
 *
 * Der Schlüssel kommt aus ENCRYPTION_KEY, sonst aus AUTH_SECRET. Ändert er sich, müssen sich
 * Gastgeber einmal neu anmelden.
 */
const PREFIX = "enc1:";
const IV_BYTES = 12;
const TAG_BYTES = 16;

let cached: { secret: string; key: Buffer } | null = null;

function storageKey() {
  const secret = process.env.ENCRYPTION_KEY || process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET fehlt: Zugangsschlüssel können nicht verschlüsselt werden");
  if (cached?.secret !== secret) {
    cached = { secret, key: Buffer.from(hkdfSync("sha256", secret, "kalenderbuchung", "zugangsschluessel", 32)) };
  }
  return cached.key;
}

export const isEncrypted = (value: string) => value.startsWith(PREFIX);

export function encryptSecret(plain: string): string;
export function encryptSecret(plain: string | null | undefined): string | null | undefined;
export function encryptSecret(plain: string | null | undefined) {
  if (!plain || isEncrypted(plain)) return plain;
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", storageKey(), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

/** Noch nicht verschlüsselte Altwerte kommen unverändert zurück. */
export function decryptSecret(stored: string): string;
export function decryptSecret(stored: string | null | undefined): string | null | undefined;
export function decryptSecret(stored: string | null | undefined) {
  if (!stored || !isEncrypted(stored)) return stored;
  const raw = Buffer.from(stored.slice(PREFIX.length), "base64url");
  const decipher = createDecipheriv("aes-256-gcm", storageKey(), raw.subarray(0, IV_BYTES));
  decipher.setAuthTag(raw.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
  try {
    return decipher.update(raw.subarray(IV_BYTES + TAG_BYTES), undefined, "utf8") + decipher.final("utf8");
  } catch {
    throw new Error("Gespeicherter Zugangsschlüssel passt nicht zu ENCRYPTION_KEY bzw. AUTH_SECRET. Bitte neu anmelden.");
  }
}

/** Für die Anzeige: null statt Fehler, wenn der Wert mit einem anderen Schlüssel gespeichert wurde. */
export function readableSecret(stored: string) {
  try {
    return decryptSecret(stored);
  } catch {
    return null;
  }
}
