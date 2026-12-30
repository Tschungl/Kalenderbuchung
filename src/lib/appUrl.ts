import type { Language } from "@prisma/client";
import { minutesOf } from "@/lib/bookable";
import { langTag } from "@/lib/texts/voice";

/** Adresse der App ohne Schrägstrich am Ende. Ein vergessenes https:// ergänzt sie selbst, leere Einträge aus .env zählen nicht. */
export function appUrl(env: Record<string, string | undefined> = process.env) {
  const given = (env.APP_URL || env.AUTH_URL || "").trim();
  try {
    return new URL(/^https?:\/\//i.test(given) ? given : `https://${given}`).origin;
  } catch {
    return "http://localhost:3000";
  }
}

/** Host der App selbst, z.B. "termine.example.com" */
export const appHost = () => new URL(appUrl()).host;

/** Kopfzeile, in der src/proxy.ts den Seiten sagt, unter welcher eigenen Domain sie aufgerufen wurden (ganze Adresse) */
export const OWN_DOMAIN = "x-own-domain";

type WithDomain = { customDomain?: string | null; domainVerifiedAt?: Date | null };
type Org = WithDomain & { slug: string };

/** Eigene Domain einer Organisation, sobald sie geprüft ist */
export const ownDomainOf = (org: WithDomain) => (org.domainVerifiedAt && org.customDomain) || null;

/** Buchungsseite, wie Kunden sie sehen: mit eigener Domain der Organisation, sobald die geprüft ist */
export function bookingPageUrl(org: Org, eventSlug?: string) {
  const domain = ownDomainOf(org);
  const base = domain ? `https://${domain}` : `${appUrl()}/${org.slug}`;
  return eventSlug ? `${base}/${eventSlug}` : base;
}

type Booked = {
  startTime: Date;
  endTime: Date;
  language: Language;
  eventType: { slug: string; language: Language | null; durationMin: number };
  organization: Org & { language: Language | null };
};

/** Noch einmal buchen, in derselben Sprache und Länge wie beim letzten Mal */
export function bookAgainUrl({ language, eventType, organization, ...booking }: Booked) {
  const minutes = minutesOf(booking);
  const query = new URLSearchParams();
  if (language !== (eventType.language ?? organization.language)) query.set("lang", langTag(language));
  if (minutes !== eventType.durationMin) query.set("duration", String(minutes));
  return `${bookingPageUrl(organization, eventType.slug)}${query.size ? `?${query}` : ""}`;
}
