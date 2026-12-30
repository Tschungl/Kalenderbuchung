import { cookies } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { SignInButtons } from "@/components/SignInButtons";
import { Logo } from "@/components/ui/Logo";
import { db } from "@/lib/db";
import { acceptInvitation, currentOrgCookie } from "@/lib/org";
import { APP_VIEWPORT } from "@/lib/theme";

export const viewport = APP_VIEWPORT;
export const metadata = { title: "Einladung", robots: { index: false } };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [invitation, session] = await Promise.all([db.invitation.findUnique({ where: { token }, include: { organization: true } }), auth()]);
  if (!invitation) notFound();
  const { organizationId, organization, acceptedAt, expiresAt } = invitation;
  const userId = session?.user?.id;
  const member = userId ? await db.membership.findUnique({ where: { userId_organizationId: { userId, organizationId } } }) : null;

  return (
    <main className="app mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <p className="mb-8 flex items-center gap-3 font-bold"><Logo />Kalenderbuchung</p>
      <div className="card space-y-5 p-8">
        <h1 className="text-3xl font-bold tracking-tight [overflow-wrap:anywhere]">Einladung zu {organization.name}</h1>
        {member ? (
          <>
            <p className="text-soft">Du gehörst schon zum Team.</p>
            <Link href="/dashboard" className="btn w-full">Zum Dashboard</Link>
          </>
        ) : acceptedAt ? (
          <>
            <p className="text-soft">Diese Einladung wurde schon angenommen. {userId ? "Bitte frag nach einer neuen." : "Warst du das? Dann melde dich einfach an."}</p>
            {!userId && <Link href="/login" className="btn w-full">Anmelden</Link>}
          </>
        ) : expiresAt < new Date() ? (
          <p className="text-soft">Diese Einladung ist abgelaufen. Bitte frag nach einer neuen.</p>
        ) : !userId ? (
          <>
            <p className="text-soft">Melde dich an. Dabei wird dein Kalender verbunden, damit Kunden nur freie Zeiten sehen.</p>
            <SignInButtons redirectTo={`/invite/${token}`} suffix="anmelden und beitreten" />
          </>
        ) : (
          <form
            action={async () => {
              "use server";
              const s = await auth();
              if (!s?.user?.id) redirect(`/invite/${token}`);
              const m = await acceptInvitation(invitation.id, s.user.id);
              // Inzwischen abgelaufen oder schon benutzt: Die Seite erklärt es
              if (!m) redirect(`/invite/${token}`);
              (await cookies()).set(currentOrgCookie(m.organizationId));
              redirect("/dashboard");
            }}
            className="space-y-5"
          >
            <p className="text-soft [overflow-wrap:anywhere]">
              Angemeldet als {session.user!.email}.
              {session.user!.email?.toLowerCase() !== invitation.email && <> Die Einladung ging an {invitation.email}.</>}
            </p>
            <button className="btn w-full">Einladung annehmen</button>
          </form>
        )}
      </div>
    </main>
  );
}
