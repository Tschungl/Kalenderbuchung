import { redirect } from "next/navigation";
import { auth, signOut } from "@/auth";
import { DeleteAccount } from "@/components/dashboard/DeleteAccount";
import { TeamLanguage } from "@/components/TeamLanguage";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { db } from "@/lib/db";
import { maySignUp } from "@/lib/signup";
import { getT, pageTitle } from "@/lib/teamLanguage";
import { APP_VIEWPORT } from "@/lib/theme";
import { createOrganization } from "../dashboard/team/actions";

export const viewport = APP_VIEWPORT;
export const generateMetadata = pageTitle("Willkommen", "Welcome");

export default async function OnboardingPage() {
  const t = await getT();
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const user = await db.user.findUnique({ where: { id: session.user.id }, select: { email: true, emailVerified: true } });
  if (!user) redirect("/login");
  const allowed = maySignUp(user);
  return (
    <TeamLanguage language={t.language}>
      <main className="app mx-auto max-w-md space-y-6 px-6 py-24">
        <div className="card space-y-2">
          <h1 className="text-2xl font-semibold">{allowed ? t("Wurdest du eingeladen?", "Were you invited?") : t("Hier geht es nur mit Einladung weiter", "You need an invitation to continue")}</h1>
          <p className="text-soft">
            {allowed
              ? t("Dann öffne den Link in deiner Einladungsmail. Danach bist du im Team.", "Then open the link in your invitation email. After that, you are in the team.")
              : t("Öffne den Link in deiner Einladungsmail, danach bist du im Team. Hast du keine, frag die Person, die diesen Server betreibt.", "Open the link in your invitation email. After that, you are in the team. If you don’t have one, ask the person who runs this server.")}{" "}
            {t("Angemeldet bist du als ", "You are signed in as ")}{user.email}.
          </p>
        </div>
        {allowed && (
          <ActionForm action={createOrganization} className="card space-y-4">
            <h2 className="text-xl font-semibold">{t("Oder eine eigene Organisation anlegen", "Or create your own organisation")}</h2>
            <label className="label" htmlFor="name">{t("Name deiner Firma oder deines Teams", "Name of your company or team")}</label>
            <input className="input" id="name" name="name" required maxLength={120} />
            <SubmitButton className="btn w-full" busy={t("Wird angelegt…", "Creating…")}>{t("Anlegen", "Create")}</SubmitButton>
          </ActionForm>
        )}
        <div className="flex flex-wrap items-center gap-3 px-6">
          <form
            action={async () => {
              "use server";
              await signOut({ redirectTo: "/login" });
            }}
          >
            <button className="btn-secondary">{t("Anderes Konto verwenden", "Use another account")}</button>
          </form>
          <DeleteAccount user={{ id: session.user.id, email: user.email }} />
        </div>
      </main>
    </TeamLanguage>
  );
}
