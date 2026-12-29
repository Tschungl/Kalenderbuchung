import type { Language } from "@prisma/client";
import { NextResponse } from "next/server";
import { errorTexts } from "@/lib/texts/errors";
import { chooseLanguage } from "@/lib/texts/voice";
import { isPrivateAddress } from "./outbound";
import { RULES, take } from "./rateLimit";

/**
 * Adresse des Besuchers. Jeder Reverse Proxy hängt die Adresse, die er sieht, hinten an
 * X-Forwarded-For an; was davor steht, kann der Besucher erfunden haben. Deshalb zählt der
 * Eintrag des eigenen Proxys (TRUSTED_PROXIES = Anzahl der Proxys vor der App, Standard 1).
 * Weitere Proxys im internen Netz (z.B. in Docker) erkennt die App an ihrer privaten Adresse.
 */
export function clientIp(headers: Headers): string {
  const chain = (headers.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  let i = Math.max(0, chain.length - Math.max(1, Number(process.env.TRUSTED_PROXIES) || 1));
  while (i > 0 && isPrivateAddress(chain[i])) i--;
  return normalizeIp(chain[i] ?? headers.get("x-real-ip") ?? "unbekannt");
}

/** IPv6-Anschlüsse bekommen ganze /64-Netze, deshalb zählt nur der vordere Teil. */
export function normalizeIp(ip: string): string {
  const bare = ip.replace(/^::ffff:(?=\d+\.)/i, "").replace(/%.*$/, "").toLowerCase();
  if (!bare.includes(":")) return bare;
  const [head, tail] = bare.split("::");
  const start = head ? head.split(":") : [];
  const end = tail ? tail.split(":") : [];
  const groups = bare.includes("::") ? [...start, ...Array(Math.max(0, 8 - start.length - end.length)).fill("0"), ...end] : start;
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

type Languages = { language: Language | null; organization: { language: Language | null } };

/** Sprache einer Anfrage. Die Buchungsseite schickt mit, welche sie gerade anzeigt (?lang=en). */
export const pageLanguage = (req: Request, et?: Languages) =>
  chooseLanguage({ lang: new URL(req.url).searchParams.get("lang"), eventType: et, org: et?.organization, accept: req.headers.get("accept-language") });

/** Antwort 429, wenn das Kontingent aufgebraucht ist, sonst null. Ohne `key` zählt die Adresse des Besuchers. */
export function limited(req: Request, rule: keyof typeof RULES, key = clientIp(req.headers)): NextResponse | null {
  const result = take(rule, key);
  if (result.ok) return null;
  return NextResponse.json({ error: errorTexts(pageLanguage(req)).tooManyRequests }, { status: 429, headers: { "Retry-After": String(result.retryAfter) } });
}

const MAX_BODY_BYTES = 64 * 1024;

/** Nullzeichen nimmt PostgreSQL nicht an. In echten Eingaben kommen sie nicht vor. */
const withoutNulls = (_key: string, value: unknown) => (typeof value === "string" ? value.replaceAll("\0", "") : value);

/** Liest JSON mit Größenlimit. null = kein gültiges JSON oder zu groß. */
export async function readJson(req: Request, maxBytes = MAX_BODY_BYTES): Promise<unknown> {
  if (Number(req.headers.get("content-length") ?? 0) > maxBytes || !req.body) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = req.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"), withoutNulls);
  } catch {
    return null;
  }
}
