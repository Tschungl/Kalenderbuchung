import Link from "next/link";
import { auth } from "@/auth";
import { LegalLinks, operatorLinks } from "@/components/LegalLinks";
import { BrandDemo } from "@/components/landing/BrandDemo";
import { PhonePage } from "@/components/landing/PhonePage";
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
type Point = { icon: IconName; title: string; text: string };
const FOR_CUSTOMERS: Point[] = [
  { icon: "link", title: "Ein Link genügt", text: "Kein Konto, keine App. Alle freien Zeiten sind sofort zu sehen, auf dem Handy und am Computer." },
  { icon: "globe", title: "In ihrer Sprache", text: "Deutsch oder Englisch, je nach Browser. Auf Deutsch entscheidest du zwischen Sie und Du." },
  { icon: "repeat", title: "Selbst verschieben und absagen", text: "Über den Link in der Bestätigung, bis zu der Frist, die du festlegst. Alle Kalender ziehen mit." },
  { icon: "chat", title: "Keine Zeit passt?", text: "Kunden schreiben, wann sie können. Der KI-Assistent sucht eine Alternative oder fragt bei dir nach." },
];
const FEATURES: Point[] = [
  { icon: "people", title: "Im Team buchbar", text: "Alle zusammen, reihum oder einzeln. Die Kalender aller Beteiligten werden gemeinsam geprüft." },
  { icon: "calendar", title: "Urlaub und Krankheit", text: "Alle Termine einer Person in einem Schritt an freie Kollegen übergeben oder absagen." },
  { icon: "phone", title: "Am Telefon vereinbart?", text: "Termine für Kunden selbst eintragen, auf Wunsch gleich als Serie. Dafür genügt ein Name." },
  { icon: "user", title: "Kurse und Gruppen", text: "Mehrere Kunden buchen denselben Termin, bis alle Plätze vergeben sind." },
  { icon: "video", title: "Videolink inklusive", text: "Google Meet, Microsoft Teams oder Zoom, für jeden Termin ein eigener Link." },
  { icon: "brush", title: "In eurem Aussehen", text: "Logo, Farbe, Schrift und eine eigene Domain. Auch direkt in der Webseite eingebettet." },
  { icon: "hidden", title: "Datenschutz eingebaut", text: "Kundendaten löschen sich nach einer festen Frist von selbst. Auskunft und Löschen gehen mit einem Klick." },
  { icon: "download", title: "Als App auf dem Handy", text: "Das Dashboard kommt mit eigenem Symbol auf den Startbildschirm und ist immer auf dem neuesten Stand." },
  { icon: "plug", title: "Offen für andere Programme", text: "Webhooks und eine REST-API geben Buchungen an CRM, Zapier oder n8n weiter." },
];
const QUESTIONS = [
  ["Welche Kalender funktionieren?", "Google Kalender, Outlook und Microsoft 365. Du kannst mehrere Konten gleichzeitig verbinden und für jeden Kalender festlegen, ob er als belegt zählt."],
  ["Was sieht die App in meinem Kalender?", "Nur, wann du belegt bist. Titel und Notizen deiner anderen Termine ruft sie nicht ab."],
  ["Kann eine Zeit doppelt gebucht werden?", "Nein. Im Moment der Buchung prüft die App alle Kalender noch einmal. Wollen zwei Kunden gleichzeitig dieselbe Zeit, bekommt sie nur einer, und der andere sieht sofort die übrigen."],
  ["Was ist mit Feiertagen und Urlaub?", "Gesetzliche Feiertage sind von selbst frei, in Deutschland nach Bundesland, dazu in Österreich, den USA, Indien und den Vereinigten Arabischen Emiraten. Urlaub trägst du mit zwei Klicks ein."],
  ["Wo liegen die Daten meiner Kunden?", "Auf diesem Server. Es gibt keine Werbung und keine Dienste, die Besucher verfolgen. Einladungen verschickt dein Kalender. Nur wenn du den KI-Assistenten einschaltest, gehen die Nachrichten aus dem Chat an dessen Anbieter Anthropic."],
];

export default async function Home() {
  const session = await auth();
  const start = session ? { href: "/dashboard", label: "Zum Dashboard" } : { href: "/login", label: "Kalender verbinden" };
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
          <Link href={start.href} className="btn mt-8 min-h-12 px-6 text-base">
            {start.label}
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

      <section className="grid items-center gap-x-16 gap-y-10 border-t border-line py-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] lg:py-20">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">So buchen deine Kunden</h2>
          <Points points={FOR_CUSTOMERS} className="mt-8 grid gap-8" />
        </div>
        <BrandDemo><PhonePage /></BrandDemo>
      </section>

      <section className="border-t border-line py-14 lg:py-20">
        <h2 className="text-3xl font-bold tracking-tight">Was im Alltag hilft</h2>
        <Points points={FEATURES} className="mt-8 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3" />
      </section>

      <section className="grid gap-x-16 gap-y-6 border-t border-line py-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:py-20">
        <h2 className="text-3xl font-bold tracking-tight">Häufige Fragen</h2>
        <div className="divide-y divide-line border-y border-line">
          {QUESTIONS.map(([question, answer]) => (
            <details key={question} className="group">
              <summary className="flex list-none items-center justify-between gap-4 py-4 font-semibold [&::-webkit-details-marker]:hidden">
                {question}
                <Icon name="down" className="h-5 w-5 text-muted transition-transform group-open:rotate-180" />
              </summary>
              <p className="max-w-prose pb-5 text-soft">{answer}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="mb-14 rounded-3xl bg-accent px-6 py-12 text-center text-on-accent sm:py-16">
        <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">Ein Link statt fünf E-Mails</h2>
        <p className="mx-auto mt-3 max-w-prose">Kalender verbinden, Terminart anlegen, Link verschicken.</p>
        <Link href={start.href} className="btn-secondary mt-8 min-h-12 px-6 text-base">
          {start.label}
          <Icon name="right" className="h-4 w-4" />
        </Link>
      </section>

      <LegalLinks {...operatorLinks()} className="border-t border-line py-8" />
    </main>
  );
}

const Points = ({ points, className }: { points: Point[]; className: string }) => (
  <ul className={className}>
    {points.map(({ icon, title, text }) => (
      <li key={title} className="flex gap-4">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent-wash text-accent-text"><Icon name={icon} /></span>
        <div>
          <h3 className="font-bold">{title}</h3>
          <p className="mt-1 max-w-prose text-soft">{text}</p>
        </div>
      </li>
    ))}
  </ul>
);
