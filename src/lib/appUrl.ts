import type { Language } from "@prisma/client";
import { langTag } from "@/lib/texts/voice";

/** Adresse der App ohne Schrägstrich am Ende */
export function appUrl() {
  return (process.env.APP_URL ?? process.env.AUTH_URL ?? "http://localhost:3000").replace(/\/$/, "");
}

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
