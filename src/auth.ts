import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import MicrosoftEntraID from "next-auth/providers/microsoft-entra-id";
import { appUrl } from "@/lib/appUrl";
import { addAccount, rememberLogin } from "@/lib/calendarSettings";
import { db } from "@/lib/db";
import { MS_SCOPES } from "@/lib/microsoft";
import { bootstrapNewUser } from "@/lib/org";
import { secureAdapter } from "@/lib/security/sessionStore";
import { emailIsProven } from "@/lib/signup";
import { signUpLanguage } from "@/lib/signUpLanguage";

// Auth.js liest seine Adresse aus AUTH_URL. Sie muss dieselbe sein wie die der App, sonst scheitert jede Anmeldung.
if (process.env.APP_URL) process.env.AUTH_URL = appUrl();

/** Anmeldungen nur anbieten, wenn sie eingerichtet sind */
export const googleEnabled = !!process.env.AUTH_GOOGLE_ID;
export const microsoftEnabled = !!process.env.AUTH_MICROSOFT_ENTRA_ID_ID;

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
          prompt: "select_account consent", // Konto immer wählen lassen, zum Beispiel für einen zweiten Kalender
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
      if (account && user.id) {
        const proven = emailIsProven(account.provider, profile) && !!user.email && profile?.email?.toLowerCase() === user.email.toLowerCase();
        if (proven) await db.user.updateMany({ where: { id: user.id, emailVerified: null }, data: { emailVerified: new Date() } });
        if (isNewUser) await bootstrapNewUser({ id: user.id, name: user.name, email: user.email }, { emailProven: proven, language: await signUpLanguage() });
        await rememberLogin(account, profile?.email);
      }
    },
    async linkAccount({ user, account }) {
      if (user.id) await addAccount(user.id, account.providerAccountId);
    },
  },
  callbacks: {
    session({ session, user }) {
      // Nur was die Seiten brauchen. Der Rest, vor allem die Sitzungs-Kennung, bleibt auf dem Server.
      return { user: { id: user.id, name: user.name, email: user.email, image: user.image, language: user.language ?? "DE" }, expires: session.expires };
    },
  },
});
