import type { Language } from "@prisma/client";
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

type Org = { slug: string; customDomain?: string | null; domainVerifiedAt?: Date | null };

/** Buchungsseite, wie Kunden sie sehen: mit eigener Domain der Organisation, sobald die geprüft ist */
export function bookingPageUrl(org: Org, eventSlug?: string) {
  const base = org.customDomain && org.domainVerifiedAt ? `https://${org.customDomain}` : `${appUrl()}/${org.slug}`;
  return eventSlug ? `${base}/${eventSlug}` : base;
}

type Booked = { language: Language; eventType: { slug: string; language: Language | null }; organization: Org & { language: Language | null } };

/** Noch einmal buchen, in derselben Sprache wie beim letzten Mal */
export function bookAgainUrl({ language, eventType, organization }: Booked) {
  const usual = eventType.language ?? organization.language;
  return `${bookingPageUrl(organization, eventType.slug)}${language === usual ? "" : `?lang=${langTag(language)}`}`;
}
