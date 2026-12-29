import Link from "next/link";
import { Icon, type IconName } from "@/components/ui/Icon";
import { connectedCalendar } from "@/lib/calendar";
import { db } from "@/lib/db";

type Step = { icon: IconName; title: string; text: string; href?: string; newTab?: boolean; done?: boolean };

/** Hilft neuen Organisationen beim Einrichten. Verschwindet mit der ersten Buchung. */
export async function FirstSteps({ org, user }: { org: { id: string; slug: string; logoUrl: string | null; welcomeText: string | null }; user: { id: string } }) {
  const [booking, accounts] = await Promise.all([
    db.booking.findFirst({ where: { organizationId: org.id }, select: { id: true } }),
    db.account.findMany({ where: { userId: user.id }, select: { provider: true, refresh_token: true, scope: true } }),
  ]);
  if (booking) return null;
  const connected = connectedCalendar(accounts) !== null;
  const steps: Step[] = [
    {
      icon: "calendar",
      title: "Kalender verbinden",
      text: connected ? "Belegte Zeiten werden automatisch ausgespart." : "Melde dich ab und wieder an und erlaube dabei den Zugriff auf deinen Kalender.",
      done: connected,
    },
    { icon: "clock", title: "Arbeitszeiten festlegen", text: "An welchen Tagen und zu welchen Uhrzeiten du Termine annimmst.", href: "/dashboard/availability" },
    { icon: "brush", title: "Seite gestalten", text: "Logo, Farbe und eine kurze Begrüßung.", href: "/dashboard/gestaltung", done: !!org.logoUrl || !!org.welcomeText },
    { icon: "external", title: "Selbst einmal buchen", text: "So siehst du, was deine Kunden sehen.", href: `/${org.slug}`, newTab: true },
  ];
  return (
    <section>
      <h2 className="section-title mb-3">Erste Schritte</h2>
      <ol className="grid gap-3 sm:grid-cols-2">
        {steps.map(({ icon, title, text, href, newTab, done }) => {
          const content = (
            <>
              <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${done ? "bg-good-wash text-good" : "bg-accent-wash text-accent-text"}`}>
                <Icon name={done ? "check" : icon} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{title}{done && <span className="sr-only"> (erledigt)</span>}</span>
                <span className="mt-0.5 block text-sm text-muted">{text}</span>
              </span>
              {href && <Icon name="right" className="h-5 w-5 self-center text-muted" />}
            </>
          );
          const box = "card flex h-full gap-3 p-4";
          return (
            <li key={title}>
              {href ? <Link href={href} target={newTab ? "_blank" : undefined} className={`${box} transition-colors hover:border-accent-text`}>{content}</Link> : <div className={box}>{content}</div>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
