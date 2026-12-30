import Link from "next/link";
import { Icon, type IconName } from "@/components/ui/Icon";
import { db } from "@/lib/db";

type Step = { icon: IconName; title: string; text: string; href?: string; newTab?: boolean; done?: boolean };

/** Hilft neuen Organisationen beim Einrichten. Verschwindet mit der ersten Buchung. */
export async function FirstSteps({ org, connected }: { org: { id: string; slug: string; logoUrl: string | null; welcomeText: string | null }; connected: boolean }) {
  if (await db.booking.findFirst({ where: { organizationId: org.id }, select: { id: true } })) return null;
  const steps: Step[] = [
    {
      icon: "calendar",
      title: "Kalender verbinden",
      text: connected ? "Belegte Zeiten werden automatisch ausgespart." : "Ohne Zugriff auf deinen Kalender zeigt die Buchungsseite keine Zeiten.",
      href: "/dashboard/availability#kalender",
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
          const link = `${box} transition-colors hover:border-accent-text`;
          return (
            <li key={title}>
              {!href ? <div className={box}>{content}</div> : newTab ? <a href={href} target="_blank" className={link}>{content}</a> : <Link href={href} className={link}>{content}</Link>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
