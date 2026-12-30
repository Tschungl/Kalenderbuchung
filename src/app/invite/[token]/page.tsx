import { cookies } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { SignInButtons } from "@/components/SignInButtons";
import { TeamLanguage } from "@/components/TeamLanguage";
import { Logo } from "@/components/ui/Logo";
import { db } from "@/lib/db";
import { acceptInvitation, currentOrgCookie } from "@/lib/org";
import { getT, openPageTitle } from "@/lib/teamLanguage";
import { APP_VIEWPORT } from "@/lib/theme";

export const viewport = APP_VIEWPORT;
export const generateMetadata = openPageTitle("Einladung", "Invitation", { robots: { index: false } });

export default async function InvitePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ lang?: string }> }) {
  const [{ token }, { lang }] = await Promise.all([params, searchParams]);
  const t = await getT(lang);
  const path = `/invite/${token}${lang ? `?lang=${t.lang}` : ""}`;
  const [invitation, session] = await Promise.all([db.invitation.findUnique({ where: { token }, include: { organization: true } }), auth()]);
  if (!invitation) notFound();
  const { organizationId, organization, acceptedAt, expiresAt } = invitation;
  const userId = session?.user?.id;
  const member = userId ? await db.membership.findUnique({ where: { userId_organizationId: { userId, organizationId } } }) : null;

  return (
    <TeamLanguage language={t.language}>
      <main className="app mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
        <p className="mb-8 flex items-center gap-3 font-bold"><Logo />Kalenderbuchung</p>
        <div className="card space-y-5 p-8">
          <h1 className="text-3xl font-bold tracking-tight [overflow-wrap:anywhere]">{t("Einladung zu ", "Invitation to ")}{organization.name}</h1>
          {member ? (
            <>
              <p className="text-soft">{t("Du gehörst schon zum Team.", "You are already in the team.")}</p>
              <Link href="/dashboard" className="btn w-full">{t("Zum Dashboard", "Go to dashboard")}</Link>
            </>
          ) : acceptedAt ? (
            <>
              <p className="text-soft">{t("Diese Einladung wurde schon angenommen. ", "This invitation has already been accepted. ")}{userId ? t("Bitte frag nach einer neuen.", "Please ask for a new one.") : t("Warst du das? Dann melde dich einfach an.", "Was that you? Then simply sign in.")}</p>
              {!userId && <Link href={lang ? `/login?lang=${t.lang}` : "/login"} className="btn w-full">{t("Anmelden", "Sign in")}</Link>}
            </>
          ) : expiresAt < new Date() ? (
            <p className="text-soft">{t("Diese Einladung ist abgelaufen. Bitte frag nach einer neuen.", "This invitation has expired. Please ask for a new one.")}</p>
          ) : !userId ? (
            <>
              <p className="text-soft">{t("Melde dich an. Dabei wird dein Kalender verbunden, damit Kunden nur freie Zeiten sehen.", "Sign in. This also connects your calendar, so that customers only see free times.")}</p>
              <SignInButtons t={t} redirectTo={path} joining />
            </>
          ) : (
            <form
              action={async () => {
                "use server";
                const s = await auth();
                if (!s?.user?.id) redirect(path);
                const m = await acceptInvitation(invitation.id, s.user.id);
                // Inzwischen abgelaufen oder schon benutzt: Die Seite erklärt es
                if (!m) redirect(path);
                (await cookies()).set(currentOrgCookie(m.organizationId));
                redirect("/dashboard");
              }}
              className="space-y-5"
            >
              <p className="text-soft [overflow-wrap:anywhere]">
                {t("Angemeldet als ", "Signed in as ")}{session.user!.email}.
                {session.user!.email?.toLowerCase() !== invitation.email && <>{t(" Die Einladung ging an ", " The invitation was sent to ")}{invitation.email}.</>}
              </p>
              <button className="btn w-full">{t("Einladung annehmen", "Accept invitation")}</button>
            </form>
          )}
        </div>
      </main>
    </TeamLanguage>
  );
}
