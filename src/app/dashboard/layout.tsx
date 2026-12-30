import type { Metadata, Viewport } from "next";
import { signOut } from "@/auth";
import { KeepFresh } from "@/components/dashboard/KeepFresh";
import { MobileNav, NavLinks } from "@/components/dashboard/NavLinks";
import { TeamLanguage } from "@/components/TeamLanguage";
import { Avatar } from "@/components/ui/Avatar";
import { Icon } from "@/components/ui/Icon";
import { Logo } from "@/components/ui/Logo";
import { WarmLink } from "@/components/ui/WarmLink";
import { openRequests } from "@/lib/bookingFilter";
import { db } from "@/lib/db";
import { isOperator } from "@/lib/operator";
import { requireMember } from "@/lib/session";
import { getT } from "@/lib/teamLanguage";
import { APP_VIEWPORT } from "@/lib/theme";
import { switchOrganization } from "./team/actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return {
    title: { default: "Dashboard", template: "%s · Kalenderbuchung" },
    robots: { index: false },
    // Nur das Dashboard lässt sich als App installieren, die Buchungsseiten der Kunden nicht
    manifest: t("/app.webmanifest", "/app.en.webmanifest"),
    appleWebApp: { title: t("Termine", "Bookings") },
    icons: { apple: "/apple-touch-icon.png" },
  };
}

// Bis an den Rand, weil es als App keine Browserleiste gibt. Den Platz für den Strich am unteren Rand lässt globals.css frei.
export const viewport: Viewport = { ...APP_VIEWPORT, viewportFit: "cover" };

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const t = await getT();
  const { user, org, memberships } = await requireMember();
  const requests = await db.booking.count({ where: openRequests({ organizationId: org.id, onlyHost: user.id }) });
  const operator = isOperator(user);
  // Öffnet einen neuen Tab, deshalb kein <Link>: Der würde die Seite hier umsonst im Voraus laden
  const bookingPage = `/${org.slug}`;
  const profile = (
    <div className="flex items-center gap-3">
      <WarmLink href="/dashboard/konto" className="-m-1.5 flex min-w-0 flex-1 items-center gap-3 rounded-lg p-1.5 hover:bg-accent-wash" title={t("Mein Konto", "My account")}>
        <Avatar name={user.name ?? user.email ?? "?"} />
        <span className="min-w-0 flex-1 text-sm">
          <span className="block truncate font-semibold">{user.name ?? user.email}</span>
          <span className="block truncate text-xs text-muted">{user.email}</span>
        </span>
      </WarmLink>
      <SignOut />
    </div>
  );
  return (
    <TeamLanguage language={t.language}>
      <div className="app camera-gap lg:grid lg:min-h-screen lg:grid-cols-[15.5rem_minmax(0,1fr)]">
        <KeepFresh />
        <header className="border-line bg-surface max-lg:border-b lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:border-r">
          <div className="flex items-center gap-3 px-4 py-3 lg:px-5 lg:pb-3 lg:pt-6">
            <Logo className="h-8 w-8 shrink-0" />
            {memberships.length > 1 ? (
              <details className="relative min-w-0 flex-1">
                <summary className="flex list-none items-center gap-1 [&::-webkit-details-marker]:hidden">
                  <OrgName name={org.name} />
                  <Icon name="down" className="h-4 w-4" />
                </summary>
                <div className="absolute left-0 z-20 mt-2 w-60 rounded-xl border border-line bg-surface p-1 shadow-xl">
                  {memberships.map((m) => (
                    <form key={m.id} action={switchOrganization.bind(null, m.organizationId)}>
                      <button className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-accent-wash">
                        <span className="truncate">{m.organization.name}</span>
                        {m.organizationId === org.id && <Icon name="check" className="h-4 w-4" />}
                      </button>
                    </form>
                  ))}
                </div>
              </details>
            ) : (
              <div className="min-w-0 flex-1"><OrgName name={org.name} /></div>
            )}
            <a href={bookingPage} target="_blank" className="btn-icon lg:hidden" aria-label={t("Buchungsseite öffnen", "Open booking page")} title={t("Buchungsseite öffnen", "Open booking page")}>
              <Icon name="external" />
            </a>
          </div>
          <nav aria-label={t("Hauptmenü", "Main menu")} className="hidden flex-1 overflow-y-auto px-3 py-3 lg:block">
            <NavLinks requests={requests} operator={operator} />
          </nav>
          <div className="hidden space-y-3 border-t border-line p-4 lg:block">
            <a href={bookingPage} target="_blank" className="btn-secondary w-full">
              {t("Buchungsseite öffnen", "Open booking page")}
              <Icon name="external" className="h-4 w-4" />
            </a>
            {profile}
          </div>
        </header>
        <main className="mx-auto w-full max-w-5xl px-4 pb-28 pt-6 sm:px-8 lg:py-10">{children}</main>
        <nav aria-label={t("Hauptmenü", "Main menu")} className="tab-bar fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface lg:hidden">
          <MobileNav requests={requests} operator={operator}>{profile}</MobileNav>
        </nav>
      </div>
    </TeamLanguage>
  );
}

function OrgName({ name }: { name: string }) {
  return <span className="line-clamp-2 min-w-0 font-bold leading-tight [overflow-wrap:anywhere]" title={name}>{name}</span>;
}

async function SignOut() {
  const t = await getT();
  return (
    <form
      action={async () => {
        "use server";
        await signOut({ redirectTo: "/" });
      }}
    >
      <button className="btn-icon h-9 w-9" aria-label={t("Abmelden", "Sign out")} title={t("Abmelden", "Sign out")}>
        <Icon name="exit" />
      </button>
    </form>
  );
}
