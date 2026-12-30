/**
 * Schutz vor Massenanfragen. Jeder Schlüssel (z.B. Adresse des Besuchers) hat ein Kontingent,
 * das sich gleichmäßig wieder auffüllt. Die Zähler liegen im Speicher des App-Prozesses, bei
 * mehreren Instanzen gilt das Kontingent also pro Instanz.
 */
export type Rule = { limit: number; windowMs: number };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export const RULES = {
  /** Freie Zeiten ansehen */
  slots: { limit: 240, windowMs: MINUTE },
  /** Aufgaben der Bot-Prüfung. Reichlich, denn hinter einem Anschluss sitzt vielleicht eine ganze Firma. */
  check: { limit: 240, windowMs: MINUTE },
  logo: { limit: 240, windowMs: MINUTE },
  /** Buchen, pro Adresse und zusätzlich pro E-Mail */
  booking: { limit: 20, windowMs: 10 * MINUTE },
  bookingEmail: { limit: 10, windowMs: HOUR },
  /** Termine, die jemand aus dem Team einträgt, pro Person */
  entry: { limit: 60, windowMs: HOUR },
  /** Absagen und Verschieben */
  manage: { limit: 30, windowMs: 10 * MINUTE },
  /** KI-Gespräche kosten Geld, deshalb enger */
  negotiation: { limit: 6, windowMs: 10 * MINUTE },
  message: { limit: 30, windowMs: 10 * MINUTE },
  /** REST-API pro Organisation */
  api: { limit: 600, windowMs: MINUTE },
  /** Falsche Schlüssel */
  denied: { limit: 20, windowMs: MINUTE },
  /** Einladungen per Mail, pro Organisation */
  invite: { limit: 30, windowMs: HOUR },
  /** Neue Organisationen, pro Person */
  organization: { limit: 5, windowMs: 24 * HOUR },
  webhookTest: { limit: 20, windowMs: 10 * MINUTE },
  /** Buchungen als Tabelle, pro Person */
  /** Übersetzungen durch die KI, pro Organisation */
  translate: { limit: 60, windowMs: HOUR },
  export: { limit: 20, windowMs: 10 * MINUTE },
} satisfies Record<string, Rule>;

type Bucket = { tokens: number; at: number };
const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 50_000;

/** Verbraucht eine Anfrage. `retryAfter` = Sekunden bis zur nächsten erlaubten. */
export function take(name: keyof typeof RULES, key: string, now = Date.now()): { ok: true } | { ok: false; retryAfter: number } {
  const { limit, windowMs } = RULES[name];
  const id = `${name}|${key}`;
  const refillPerMs = limit / windowMs;
  const bucket = buckets.get(id);
  const tokens = bucket ? Math.min(limit, bucket.tokens + (now - bucket.at) * refillPerMs) : limit;
  // Ans Ende der Map, damit beim Aufräumen die am längsten ungenutzten zuerst gehen
  buckets.delete(id);
  if (tokens < 1) {
    buckets.set(id, { tokens, at: now });
    return { ok: false, retryAfter: Math.ceil((1 - tokens) / refillPerMs / 1000) };
  }
  buckets.set(id, { tokens: tokens - 1, at: now });
  if (buckets.size > MAX_BUCKETS) buckets.delete(buckets.keys().next().value!);
  return { ok: true };
}

/** Nur für Tests */
export const resetRateLimits = () => buckets.clear();
