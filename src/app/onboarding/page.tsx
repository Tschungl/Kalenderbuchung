import { redirect } from "next/navigation";
import { auth, signOut } from "@/auth";
import { DeleteAccount } from "@/components/dashboard/DeleteAccount";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { db } from "@/lib/db";
import { maySignUp } from "@/lib/signup";
import { APP_VIEWPORT } from "@/lib/theme";
import { createOrganization } from "../dashboard/team/actions";

export const viewport = APP_VIEWPORT;
export const metadata = { title: "Willkommen" };

export default async function OnboardingPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const user = await db.user.findUnique({ where: { id: session.user.id }, select: { email: true, emailVerified: true } });
  if (!user) redirect("/login");
  const allowed = maySignUp(user);
  return (
    <main className="app mx-auto max-w-md space-y-6 px-6 py-24">
      <div className="card space-y-2">
        <h1 className="text-2xl font-semibold">{allowed ? "Wurdest du eingeladen?" : "Hier geht es nur mit Einladung weiter"}</h1>
        <p className="text-soft">
          {allowed
            ? "Dann öffne den Link in deiner Einladungsmail. Danach bist du im Team."
            : "Öffne den Link in deiner Einladungsmail, danach bist du im Team. Hast du keine, frag die Person, die diesen Server betreibt."}{" "}
          Angemeldet bist du als {user.email}.
        </p>
      </div>
      {allowed && (
        <ActionForm action={createOrganization} className="card space-y-4">
          <h2 className="text-xl font-semibold">Oder eine eigene Organisation anlegen</h2>
          <label className="label" htmlFor="name">Name deiner Firma oder deines Teams</label>
          <input className="input" id="name" name="name" required maxLength={120} />
          <SubmitButton className="btn w-full" busy="Wird angelegt…">Anlegen</SubmitButton>
        </ActionForm>
      )}
      <div className="flex flex-wrap items-center gap-3 px-6">
        <form
          action={async () => {
            "use server";
            await signOut({ redirectTo: "/login" });
          }}
        >
          <button className="btn-secondary btn-sm">Anderes Konto verwenden</button>
        </form>
        <DeleteAccount user={{ id: session.user.id, email: user.email }} />
      </div>
    </main>
  );
}
