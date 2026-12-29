import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { LegalLinks, operatorLinks } from "@/components/LegalLinks";
import { SignInButtons } from "@/components/SignInButtons";
import { Logo } from "@/components/ui/Logo";
import { APP_VIEWPORT } from "@/lib/theme";

export const viewport = APP_VIEWPORT;
export const metadata = { title: "Anmelden" };

/** Texte zu den Fehlerkennungen von Auth.js */
const ERRORS: Record<string, string> = {
  OAuthAccountNotLinked:
    "Für diese E-Mail-Adresse gibt es schon ein Konto mit der anderen Anmeldung. Bitte melde dich so an wie beim ersten Mal.",
  OAuthCallbackError: "Die Anmeldung wurde abgebrochen. Bitte versuche es noch einmal und erlaube den Zugriff auf den Kalender.",
  AccessDenied: "Mit diesem Konto ist der Zugang nicht erlaubt.",
  Configuration: "Die Anmeldung ist auf diesem Server noch nicht fertig eingerichtet. Bitte wende dich an die Person, die ihn betreibt.",
};

/** Wer angemeldet mit einem Fehler zurückkommt, wollte ein weiteres Konto verbinden (siehe Verfügbarkeit) */
const LINK_ERRORS: Record<string, string> = {
  OAuthAccountNotLinked: "Mit diesem Konto gibt es schon einen eigenen Zugang. Es lässt sich deshalb nicht zusätzlich verbinden.",
  OAuthCallbackError: "Du hast abgebrochen oder den Zugriff nicht erlaubt. An deinen Kalendern hat sich nichts geändert.",
};

const messageFor = (error: string, texts: Record<string, string>) => (Object.hasOwn(texts, error) ? texts[error] : "Das hat nicht geklappt. Bitte versuche es noch einmal.");

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; geloescht?: string }> }) {
  const [{ error, geloescht }, session] = await Promise.all([searchParams, auth()]);
  const signedIn = !!session?.user;
  if (signedIn && !error) redirect("/dashboard");
  const message = error && messageFor(error, signedIn ? { ...ERRORS, ...LINK_ERRORS } : ERRORS);
  return (
    <main className="app mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <Link href="/" className="mb-8 flex items-center gap-3 self-start font-bold"><Logo />Kalenderbuchung</Link>
      <div className="card space-y-5 p-8">
        <h1 className="text-3xl font-bold tracking-tight">{signedIn ? "Konto nicht verbunden" : "Anmelden"}</h1>
        {geloescht && !signedIn && <p role="status" className="rounded-lg bg-good-wash p-3 text-sm text-good">Dein Zugang ist gelöscht.</p>}
        {message && <p role="alert" className="rounded-lg bg-bad-wash p-3 text-sm text-bad">{message}</p>}
        {signedIn ? (
          <Link href="/dashboard/availability#kalender" className="btn w-full">Zurück zu deinen Kalendern</Link>
        ) : (
          <>
            <p className="text-soft">
              Melde dich mit dem Konto an, in dem dein Kalender liegt. Wir lesen daraus belegte Zeiten und tragen gebuchte Termine ein.
            </p>
            <SignInButtons redirectTo="/dashboard" />
          </>
        )}
      </div>
      <LegalLinks {...operatorLinks()} className="mt-8" />
    </main>
  );
}
