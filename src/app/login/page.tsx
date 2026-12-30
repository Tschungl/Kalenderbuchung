import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { LanguageLink } from "@/components/LanguageLink";
import { LegalLinks, operatorLinks } from "@/components/LegalLinks";
import { SignInButtons } from "@/components/SignInButtons";
import { TeamLanguage } from "@/components/TeamLanguage";
import { Logo } from "@/components/ui/Logo";
import { getT, openPageTitle } from "@/lib/teamLanguage";
import { both, type Both } from "@/lib/texts/team";
import { voiceOf } from "@/lib/texts/voice";
import { APP_VIEWPORT } from "@/lib/theme";

export const viewport = APP_VIEWPORT;
export const generateMetadata = openPageTitle("Anmelden", "Sign in");

/** Texte zu den Fehlerkennungen von Auth.js */
const ERRORS: Record<string, Both> = {
  OAuthAccountNotLinked:
    both("Für diese E-Mail-Adresse gibt es schon ein Konto mit der anderen Anmeldung. Bitte melde dich so an wie beim ersten Mal.", "There is already an account for this email address using the other sign-in method. Please sign in the same way as the first time."),
  OAuthCallbackError: both("Die Anmeldung wurde abgebrochen. Bitte versuche es noch einmal und erlaube den Zugriff auf den Kalender.", "Sign-in was cancelled. Please try again and allow access to the calendar."),
  AccessDenied: both("Mit diesem Konto ist der Zugang nicht erlaubt.", "Access is not permitted with this account."),
  Configuration: both("Die Anmeldung ist auf diesem Server noch nicht fertig eingerichtet. Bitte wende dich an die Person, die ihn betreibt.", "Sign-in has not been fully set up on this server yet. Please contact the person who runs it."),
};

/** Wer angemeldet mit einem Fehler zurückkommt, wollte ein weiteres Konto verbinden (siehe Verfügbarkeit) */
const LINK_ERRORS: Record<string, Both> = {
  OAuthAccountNotLinked: both("Mit diesem Konto gibt es schon einen eigenen Zugang. Es lässt sich deshalb nicht zusätzlich verbinden.", "This account already has its own access. It therefore can’t be connected as well."),
  OAuthCallbackError: both("Du hast abgebrochen oder den Zugriff nicht erlaubt. An deinen Kalendern hat sich nichts geändert.", "You cancelled or did not allow access. Nothing has changed in your calendars."),
};

const messageFor = (error: string, texts: Record<string, Both>) => (Object.hasOwn(texts, error) ? texts[error] : both("Das hat nicht geklappt. Bitte versuche es noch einmal.", "That didn’t work. Please try again."));

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; geloescht?: string; lang?: string }> }) {
  const [{ error, geloescht, lang }, session] = await Promise.all([searchParams, auth()]);
  const t = await getT(lang);
  const signedIn = !!session?.user;
  if (signedIn && !error) redirect("/dashboard");
  const message = error && messageFor(error, signedIn ? { ...ERRORS, ...LINK_ERRORS } : ERRORS);
  return (
    <TeamLanguage language={t.language}>
      <main className="app mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
        <Link href={lang ? `/?lang=${t.lang}` : "/"} className="mb-8 flex items-center gap-3 self-start font-bold"><Logo />Kalenderbuchung</Link>
        <div className="card space-y-5 p-8">
          <h1 className="text-3xl font-bold tracking-tight">{signedIn ? t("Konto nicht verbunden", "Account not connected") : t("Anmelden", "Sign in")}</h1>
          {geloescht && !signedIn && <p role="status" className="rounded-lg bg-good-wash p-3 text-sm text-good">{t("Dein Zugang ist gelöscht.", "Your account has been deleted.")}</p>}
          {message && <p role="alert" className="rounded-lg bg-bad-wash p-3 text-sm text-bad">{t(message)}</p>}
          {signedIn ? (
            <Link href="/dashboard/availability#kalender" className="btn w-full">{t("Zurück zu deinen Kalendern", "Back to your calendars")}</Link>
          ) : (
            <>
              <p className="text-soft">
                {t("Melde dich mit dem Konto an, in dem dein Kalender liegt. Wir lesen daraus belegte Zeiten und tragen gebuchte Termine ein.", "Sign in with the account that contains your calendar. We read your busy times from it and add booked appointments.")}
              </p>
              <SignInButtons t={t} redirectTo="/dashboard" />
            </>
          )}
        </div>
        <LegalLinks {...operatorLinks()} voice={voiceOf(t.language, "SIE")} className="mt-8">{!signedIn && <LanguageLink t={t} path="/login" />}</LegalLinks>
      </main>
    </TeamLanguage>
  );
}
