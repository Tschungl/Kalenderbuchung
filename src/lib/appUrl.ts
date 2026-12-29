/** Adresse der App ohne Schrägstrich am Ende */
export function appUrl() {
  return (process.env.APP_URL ?? process.env.AUTH_URL ?? "http://localhost:3000").replace(/\/$/, "");
}

/** Buchungsseite, wie Kunden sie sehen: mit eigener Domain der Organisation, sobald die geprüft ist */
export function bookingPageUrl(org: { slug: string; customDomain?: string | null; domainVerifiedAt?: Date | null }, eventSlug?: string) {
  const base = org.customDomain && org.domainVerifiedAt ? `https://${org.customDomain}` : `${appUrl()}/${org.slug}`;
  return eventSlug ? `${base}/${eventSlug}` : base;
}
