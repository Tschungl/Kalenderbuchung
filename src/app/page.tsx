import Link from "next/link";
import { auth } from "@/auth";
import { LegalLinks, operatorLinks } from "@/components/LegalLinks";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Logo } from "@/components/ui/Logo";

const BUSY = [
  { who: "Kalender von Anna", blocks: [[0, 2], [3, 2], [7, 1]] },
  { who: "Kalender von Jonas", blocks: [[1, 3], [6, 2]] },
];
const HOURS = ["9", "10", "11", "12", "13", "14", "15", "16"];
/** Stunde, in der beide frei haben */
const FREE = 5;

const STEPS = [
  ["Kalender verbinden", "Du meldest dich mit deinem Google- oder Microsoft-Konto an. Belegte Zeiten sind damit schon bekannt."],
  ["Link teilen", "In einer E-Mail, in der Signatur oder direkt auf deiner Webseite. Jede Terminart hat ihre eigene Seite."],
  ["Termine annehmen", "Kunden wählen eine freie Zeit. Einladung, Videolink und Erinnerung verschicken sich von selbst."],
];
const FEATURES: { icon: IconName; title: string; text: string }[] = [
  { icon: "people", title: "Im Team buchbar", text: "Alle zusammen, reihum oder einzeln. Die Kalender aller Beteiligten werden gemeinsam geprüft." },
  { icon: "chat", title: "Keine Zeit passt?", text: "Kunden schreiben, wann sie können. Der KI-Assistent sucht eine Alternative oder fragt bei dir nach." },
  { icon: "brush", title: "In eurem Aussehen", text: "Logo, Farbe, Schrift und eine eigene Domain. Auch direkt in der Webseite eingebettet." },
  { icon: "video", title: "Videolink inklusive", text: "Google Meet, Microsoft Teams oder Zoom, für jeden Termin ein eigener Link." },
  { icon: "repeat", title: "Selbst verschieben", text: "Kunden ändern oder stornieren über den Link in ihrer Bestätigung. Alle Kalender ziehen mit." },
  { icon: "plug", title: "Offen für andere Programme", text: "Webhooks und eine REST-API geben Buchungen an CRM, Zapier oder n8n weiter." },
];

export default async function Home() {
  const session = await auth();
  return (
    <main className="app mx-auto max-w-6xl px-5 py-6 sm:px-8">
      <header className="flex items-center justify-between">
        <span className="flex items-center gap-3 font-bold"><Logo />Kalenderbuchung</span>
        <Link href={session ? "/dashboard" : "/login"} className="btn-secondary">{session ? "Zum Dashboard" : "Anmelden"}</Link>
      </header>

      <section className="grid items-center gap-12 py-16 lg:grid-cols-2 lg:py-28">
        <div>
          <h1 className="text-5xl font-bold leading-[1.02] tracking-tighter sm:text-6xl">Termine buchen, ohne Hin und Her</h1>
          <p className="mt-6 max-w-prose text-lg text-soft">
            Verbinde deinen Google- oder Outlook-Kalender und teile einen Link. Kunden sehen nur Zeiten, in denen du und dein Team wirklich frei sind.
          </p>
          <Link href={session ? "/dashboard" : "/login"} className="btn mt-8 min-h-12 px-6 text-base">
            {session ? "Zum Dashboard" : "Kalender verbinden"}
            <Icon name="right" className="h-4 w-4" />
          </Link>
        </div>

        <figure className="rounded-3xl bg-accent p-5 text-on-accent sm:p-8" aria-label="Beispiel: Zwei Kalender haben nur um 14 Uhr gemeinsam Zeit">
          <div aria-hidden="true">
            <div className="grid grid-cols-8 text-center text-sm font-medium tabular-nums">
              {HOURS.map((h) => <span key={h}>{h}</span>)}
            </div>
            <div className="relative mt-3 space-y-5">
              <span className="absolute inset-y-0 rounded-xl bg-sun" style={{ left: `${(FREE / 8) * 100}%`, width: "12.5%" }} />
              {BUSY.map((row) => (
                <div key={row.who}>
                  <p className="mb-2 text-sm">{row.who}</p>
                  <div className="relative h-14 rounded-xl border border-on-accent/30">
                    {row.blocks.map(([start, length]) => (
                      <span key={start} className="absolute inset-y-1 rounded-lg bg-on-accent/25" style={{ left: `calc(${(start / 8) * 100}% + 3px)`, width: `calc(${(length / 8) * 100}% - 6px)` }} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
          <figcaption className="mt-6 rounded-2xl bg-surface p-4 text-ink">
            <span className="block text-sm text-muted">Für Kunden buchbar</span>
            <span className="text-2xl font-bold tabular-nums tracking-tight">14:00 bis 15:00 Uhr</span>
          </figcaption>
        </figure>
      </section>

      <section className="border-t border-line py-14">
        <h2 className="text-3xl font-bold tracking-tight">In drei Schritten eingerichtet</h2>
        <ol className="mt-8 grid gap-x-10 gap-y-8 sm:grid-cols-3">
          {STEPS.map(([title, text], i) => (
            <li key={title}>
              <span className="grid h-10 w-10 place-items-center rounded-full bg-accent font-bold text-on-accent">{i + 1}</span>
              <h3 className="mt-4 text-lg font-bold">{title}</h3>
              <p className="mt-1 text-soft">{text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="border-t border-line py-14">
        <h2 className="text-3xl font-bold tracking-tight">Alles dabei</h2>
        <ul className="mt-8 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon, title, text }) => (
            <li key={title} className="flex gap-4">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent-wash text-accent-text"><Icon name={icon} /></span>
              <div>
                <h3 className="font-bold">{title}</h3>
                <p className="mt-1 text-soft">{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <LegalLinks {...operatorLinks()} className="border-t border-line py-8" />
    </main>
  );
}
