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

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const [{ error }, session] = await Promise.all([searchParams, auth()]);
  if (session?.user && !error) redirect("/dashboard");
  const message = error && (Object.hasOwn(ERRORS, error) ? ERRORS[error] : "Die Anmeldung hat nicht geklappt. Bitte versuche es noch einmal.");
  return (
    <main className="app mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <Link href="/" className="mb-8 flex items-center gap-3 self-start font-bold"><Logo />Kalenderbuchung</Link>
      <div className="card space-y-5 p-8">
        <h1 className="text-3xl font-bold tracking-tight">Anmelden</h1>
        {message && <p role="alert" className="rounded-lg bg-bad-wash p-3 text-sm text-bad">{message}</p>}
        <p className="text-soft">
          Melde dich mit dem Konto an, in dem dein Kalender liegt. Wir lesen daraus belegte Zeiten und tragen gebuchte Termine ein.
        </p>
        <SignInButtons redirectTo="/dashboard" />
      </div>
      <LegalLinks {...operatorLinks()} className="mt-8" />
    </main>
  );
}
