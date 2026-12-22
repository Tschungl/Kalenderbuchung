import Link from "next/link";
import { SignInButtons } from "@/components/SignInButtons";
import { Logo } from "@/components/ui/Logo";

export const metadata = { title: "Anmelden" };

export default function LoginPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <Link href="/" className="mb-8 flex items-center gap-3 self-start font-bold"><Logo />Kalenderbuchung</Link>
      <div className="card space-y-5 p-8">
        <h1 className="text-3xl font-bold tracking-tight">Anmelden</h1>
        <p className="text-soft">
          Melde dich mit dem Konto an, in dem dein Kalender liegt. Wir lesen daraus belegte Zeiten und tragen gebuchte Termine ein.
        </p>
        <SignInButtons redirectTo="/dashboard" />
      </div>
    </main>
  );
}
