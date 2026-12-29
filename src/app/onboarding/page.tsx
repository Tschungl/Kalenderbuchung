import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { DeleteAccount } from "@/components/dashboard/DeleteAccount";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { createOrganization } from "../dashboard/team/actions";
import { APP_VIEWPORT } from "@/lib/theme";

export const viewport = APP_VIEWPORT;
export const metadata = { title: "Organisation anlegen" };

export default async function OnboardingPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  return (
    <main className="app mx-auto max-w-md space-y-6 px-6 py-24">
      <div className="card space-y-2">
        <h1 className="text-2xl font-semibold">Wurdest du eingeladen?</h1>
        <p className="text-soft">
          Dann öffne den Link in deiner Einladungsmail. Danach bist du im Team. Angemeldet bist du als {session.user.email}.
        </p>
      </div>
      <ActionForm action={createOrganization} className="card space-y-4">
        <h2 className="text-xl font-semibold">Oder eine eigene Organisation anlegen</h2>
        <label className="label" htmlFor="name">Name deiner Firma oder deines Teams</label>
        <input className="input" id="name" name="name" required maxLength={120} />
        <SubmitButton className="btn w-full" busy="Wird angelegt…">Anlegen</SubmitButton>
      </ActionForm>
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 text-sm text-soft">
        Du brauchst den Zugang nicht mehr?
        <DeleteAccount user={{ id: session.user.id, email: session.user.email ?? null }} />
      </div>
    </main>
  );
}
