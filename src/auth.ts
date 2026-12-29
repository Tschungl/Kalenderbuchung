import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import MicrosoftEntraID from "next-auth/providers/microsoft-entra-id";
import { db } from "@/lib/db";
import { bootstrapNewUser } from "@/lib/org";
import { MS_PROVIDER, MS_SCOPES } from "@/lib/microsoft";
import { encryptSecret } from "@/lib/security/crypto";
import { secureAdapter } from "@/lib/security/sessionStore";

/** Outlook-Login nur anbieten, wenn eine Microsoft-App eingerichtet ist. */
export const microsoftEnabled = !!process.env.AUTH_MICROSOFT_ENTRA_ID_ID;

/**
 * Ist bewiesen, dass die E-Mail-Adresse der Person gehört? Google bestätigt das. Bei Microsoft kann
 * jeder Verwalter einer fremden Firma beliebige Adressen eintragen, außer die Anmeldung ist auf die
 * eigene Firma beschränkt (AUTH_MICROSOFT_ENTRA_ID_ISSUER mit fester Mandanten-ID).
 */
export function emailIsProven(provider: string, profile?: { email_verified?: unknown }) {
  if (provider === "google") return profile?.email_verified === true;
  const tenant = (process.env.AUTH_MICROSOFT_ENTRA_ID_ISSUER ?? "").match(/microsoftonline\.com\/([^/]+)/)?.[1];
  return provider === MS_PROVIDER && !!tenant && !["common", "organizations", "consumers"].includes(tenant);
}

/** Google-Berechtigungen: Login + Kalender lesen (Belegt-Zeiten) + Termine anlegen. */
export const GOOGLE_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/calendar.readonly",
  "https://www.googleapis.com/auth/calendar.events",
].join(" ");

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: secureAdapter(db),
  session: { strategy: "database" },
  trustHost: true,
  providers: [
    Google({
      authorization: {
        params: {
          scope: GOOGLE_SCOPES,
          access_type: "offline", // liefert Refresh-Token für Hintergrundzugriff
          prompt: "consent",
          include_granted_scopes: "true",
        },
      },
    }),
    ...(microsoftEnabled
      ? [
          MicrosoftEntraID({
            // Profilbild nicht als Base64 in der Datenbank speichern
            profilePhotoSize: 48,
            authorization: { params: { scope: MS_SCOPES, prompt: "select_account" } },
          }),
        ]
      : []),
  ],
  pages: { signIn: "/login", error: "/login" },
  events: {
    async signIn({ user, account, profile, isNewUser }) {
      if (isNewUser && user.id && account) {
        await bootstrapNewUser(
          { id: user.id, name: user.name, email: user.email },
          { emailProven: emailIsProven(account.provider, profile) },
        );
      }
      // Bei erneutem Login neue Tokens speichern (Google schickt Refresh-Token nur mit prompt=consent)
      if ((account?.provider === "google" || account?.provider === MS_PROVIDER) && account.refresh_token) {
        await db.account.updateMany({
          where: { provider: account.provider, providerAccountId: account.providerAccountId },
          data: {
            access_token: encryptSecret(account.access_token),
            refresh_token: encryptSecret(account.refresh_token),
            expires_at: account.expires_at,
            scope: account.scope,
          },
        });
      }
    },
  },
  callbacks: {
    session({ session, user }) {
      // Nur was die Seiten brauchen. Der Rest, vor allem die Sitzungs-Kennung, bleibt auf dem Server.
      return { user: { id: user.id, name: user.name, email: user.email, image: user.image }, expires: session.expires };
    },
  },
});
