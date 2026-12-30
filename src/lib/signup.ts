import { MS_PROVIDER } from "@/lib/calendarAccounts";

/**
 * Ist bewiesen, dass die E-Mail-Adresse der Person gehört? Google bestätigt das. Bei Microsoft kann
 * jeder Verwalter einer fremden Firma beliebige Adressen eintragen, außer die Anmeldung ist auf die
 * eigene Firma beschränkt (AUTH_MICROSOFT_ENTRA_ID_ISSUER mit fester Mandanten-ID).
 */
export function emailIsProven(provider: string, profile?: { email_verified?: unknown }) {
  return provider === "google" ? profile?.email_verified === true : provider === MS_PROVIDER && ownTenantOnly();
}

/** Lässt die Microsoft-Anmeldung nur die eigene Firma zu? */
export function ownTenantOnly() {
  const tenant = (process.env.AUTH_MICROSOFT_ENTRA_ID_ISSUER ?? "").match(/microsoftonline\.com\/([^/]+)/)?.[1];
  return !!tenant && !["common", "organizations", "consumers"].includes(tenant);
}

/**
 * Wer auf diesem Server eine eigene Organisation anlegen darf. SIGNUP_ALLOWED enthält E-Mail-Adressen und Domains
 * mit Komma getrennt, z.B. "firma.de, kim@partner.de". Leer heißt: alle, die sich anmelden.
 * Eingeladene brauchen keinen Eintrag, sie treten nur der Organisation bei, die sie eingeladen hat.
 */
export const signupList = (env: Record<string, string | undefined> = process.env) =>
  (env.SIGNUP_ALLOWED ?? "")
    .toLowerCase()
    .split(/[\s,;]+/)
    .map((entry) => entry.replace(/^@/, ""))
    .filter(Boolean);

/** `emailVerified`: Seit wann bewiesen ist, dass die Adresse der Person gehört (siehe emailIsProven) */
export function maySignUp({ email, emailVerified }: { email?: string | null; emailVerified?: Date | null }) {
  const list = signupList();
  if (!list.length) return true;
  if (!email || !emailVerified) return false;
  const address = email.toLowerCase();
  const domain = address.split("@").at(-1);
  return address.includes("@") && list.some((entry) => entry === (entry.includes("@") ? address : domain));
}
