import type { Metadata } from "next";
import Link from "next/link";
import { signOut } from "@/auth";
import { NavLinks } from "@/components/dashboard/NavLinks";
import { Avatar } from "@/components/ui/Avatar";
import { Icon } from "@/components/ui/Icon";
import { Logo } from "@/components/ui/Logo";
import { requireMember } from "@/lib/session";
import { switchOrganization } from "./team/actions";

export const metadata: Metadata = { title: { default: "Dashboard", template: "%s · Kalenderbuchung" }, robots: { index: false } };

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { user, org, memberships } = await requireMember();
  const orgName = <span className="block min-w-0 truncate font-bold">{org.name}</span>;
  return (
    <div className="lg:grid lg:min-h-screen lg:grid-cols-[15.5rem_minmax(0,1fr)]">
      <header className="border-line bg-surface max-lg:border-b lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:border-r">
        <div className="flex items-center gap-3 px-4 pb-3 pt-4 lg:px-5 lg:pt-6">
          <Logo className="h-8 w-8 shrink-0" />
          {memberships.length > 1 ? (
            <details className="relative min-w-0 flex-1">
              <summary className="flex list-none items-center gap-1 [&::-webkit-details-marker]:hidden">
                {orgName}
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
            <div className="min-w-0 flex-1">{orgName}</div>
          )}
          <SignOut className="btn-icon lg:hidden" />
        </div>
        <nav aria-label="Hauptmenü" className="overflow-x-auto px-3 pb-3 lg:flex-1 lg:overflow-y-auto lg:py-3">
          <NavLinks />
        </nav>
        <div className="hidden space-y-3 border-t border-line p-4 lg:block">
          <Link href={`/${org.slug}`} target="_blank" className="btn-secondary w-full">
            Buchungsseite öffnen
            <Icon name="external" className="h-4 w-4" />
          </Link>
          <div className="flex items-center gap-3">
            <Avatar name={user.name ?? user.email ?? "?"} />
            <div className="min-w-0 flex-1 text-sm">
              <p className="truncate font-semibold">{user.name ?? user.email}</p>
              <p className="truncate text-xs text-muted">{user.email}</p>
            </div>
            <SignOut className="btn-icon h-8 w-8" />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-8 lg:py-10">{children}</main>
    </div>
  );
}

function SignOut({ className }: { className: string }) {
  return (
    <form
      action={async () => {
        "use server";
        await signOut({ redirectTo: "/" });
      }}
    >
      <button className={className} aria-label="Abmelden" title="Abmelden">
        <Icon name="exit" className="h-5 w-5" />
      </button>
    </form>
  );
}
