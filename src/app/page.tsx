import Link from "next/link";
import { auth } from "@/auth";
import { LanguageLink } from "@/components/LanguageLink";
import { LegalLinks, operatorLinks } from "@/components/LegalLinks";
import { TeamLanguage } from "@/components/TeamLanguage";
import { BrandDemo } from "@/components/landing/BrandDemo";
import { PhonePage } from "@/components/landing/PhonePage";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Logo } from "@/components/ui/Logo";
import { getT } from "@/lib/teamLanguage";
import { both, type Both, type T } from "@/lib/texts/team";
import { voiceOf } from "@/lib/texts/voice";

const BUSY = [
  { who: both("Kalender von Anna", "Anna’s calendar"), blocks: [[0, 2], [3, 2], [7, 1]] },
  { who: both("Kalender von Jonas", "Jonas’s calendar"), blocks: [[1, 3], [6, 2]] },
];
const HOURS = ["9", "10", "11", "12", "13", "14", "15", "16"];
/** Stunde, in der beide frei haben */
const FREE = 5;

const STEPS = [
  [both("Kalender verbinden", "Connect calendar"), both("Du meldest dich mit deinem Google- oder Microsoft-Konto an. Belegte Zeiten sind damit schon bekannt.", "Sign in with your Google or Microsoft account. Your busy times are then already known.")],
  [both("Link teilen", "Share your link"), both("In einer E-Mail, in der Signatur oder direkt auf deiner Webseite. Jede Terminart hat ihre eigene Seite.", "In an email, in your signature or directly on your website. Each type of appointment has its own page.")],
  [both("Termine annehmen", "Take appointments"), both("Kunden wählen eine freie Zeit. Einladung, Videolink und Erinnerung verschicken sich von selbst.", "Customers choose a free time. The invitation, video link and reminder are sent automatically.")],
];
type Point = { icon: IconName; title: Both; text: Both };
const FOR_CUSTOMERS: Point[] = [
  { icon: "link", title: both("Ein Link genügt", "One link is all it takes"), text: both("Kein Konto, keine App. Alle freien Zeiten sind sofort zu sehen, auf dem Handy und am Computer.", "No account, no app. All free times are visible immediately, on phone and computer.") },
  { icon: "globe", title: both("In ihrer Sprache", "In their language"), text: both("Deutsch oder Englisch, je nach Browser. Auf Deutsch entscheidest du zwischen Sie und Du.", "German or English, depending on the browser.") },
  { icon: "repeat", title: both("Selbst verschieben und absagen", "Reschedule and cancel themselves"), text: both("Über den Link in der Bestätigung, bis zu der Frist, die du festlegst. Alle Kalender ziehen mit.", "Using the link in the confirmation, up to the deadline you set. All calendars are updated.") },
  { icon: "chat", title: both("Keine Zeit passt?", "No time suits?"), text: both("Kunden schreiben, wann sie können. Der KI-Assistent sucht eine Alternative oder fragt bei dir nach.", "Customers write when they are available. The AI assistant finds an alternative or checks with you.") },
];
const FEATURES: Point[] = [
  { icon: "people", title: both("Im Team buchbar", "Bookable as a team"), text: both("Alle zusammen, reihum oder einzeln. Die Kalender aller Beteiligten werden gemeinsam geprüft.", "Everyone together, taking turns or individually. The calendars of everyone involved are checked together.") },
  { icon: "calendar", title: both("Urlaub und Krankheit", "Holiday and sick leave"), text: both("Alle Termine einer Person in einem Schritt an freie Kollegen übergeben oder absagen.", "Hand over all of a person’s appointments to free colleagues, or cancel them, in one step.") },
  { icon: "phone", title: both("Am Telefon vereinbart?", "Agreed over the phone?"), text: both("Termine für Kunden selbst eintragen, auf Wunsch gleich als Serie. Dafür genügt ein Name.", "Add appointments for customers yourself, or a whole series at once. A name is all you need.") },
  { icon: "user", title: both("Kurse und Gruppen", "Classes and groups"), text: both("Mehrere Kunden buchen denselben Termin, bis alle Plätze vergeben sind.", "Several customers book the same appointment until all places are taken.") },
  { icon: "video", title: both("Videolink inklusive", "Video link included"), text: both("Google Meet, Microsoft Teams oder Zoom, für jeden Termin ein eigener Link.", "Google Meet, Microsoft Teams or Zoom, with a separate link for each appointment.") },
  { icon: "brush", title: both("In eurem Aussehen", "In your look"), text: both("Logo, Farbe, Schrift und eine eigene Domain. Auch direkt in der Webseite eingebettet.", "Logo, colour, font and your own domain. Can also be embedded directly in your website.") },
  { icon: "hidden", title: both("Datenschutz eingebaut", "Privacy built in"), text: both("Kundendaten löschen sich nach einer festen Frist von selbst. Auskunft und Löschen gehen mit einem Klick.", "Customer data is deleted automatically after a fixed period. Data reports and deletion take one click.") },
  { icon: "download", title: both("Als App auf dem Handy", "As an app on your phone"), text: both("Das Dashboard kommt mit eigenem Symbol auf den Startbildschirm und ist immer auf dem neuesten Stand.", "The dashboard gets its own icon on your home screen and is always up to date.") },
  { icon: "plug", title: both("Offen für andere Programme", "Open to other programs"), text: both("Webhooks und eine REST-API geben Buchungen an CRM, Zapier oder n8n weiter.", "Webhooks and a REST API pass bookings on to a CRM, Zapier or n8n.") },
];
const QUESTIONS = [
  [both("Welche Kalender funktionieren?", "Which calendars work?"), both("Google Kalender, Outlook und Microsoft 365. Du kannst mehrere Konten gleichzeitig verbinden und für jeden Kalender festlegen, ob er als belegt zählt.", "Google Calendar, Outlook and Microsoft 365. You can connect several accounts at once and decide for each calendar whether it counts as busy.")],
  [both("Was sieht die App in meinem Kalender?", "What does the app see in my calendar?"), both("Nur, wann du belegt bist. Titel und Notizen deiner anderen Termine ruft sie nicht ab.", "Only when you are busy. It does not retrieve the titles or notes of your other appointments.")],
  [both("Kann eine Zeit doppelt gebucht werden?", "Can a time be booked twice?"), both("Nein. Im Moment der Buchung prüft die App alle Kalender noch einmal. Wollen zwei Kunden gleichzeitig dieselbe Zeit, bekommt sie nur einer, und der andere sieht sofort die übrigen.", "No. At the moment of booking, the app checks all calendars again. If two customers want the same time at once, only one gets it, and the other immediately sees the remaining times.")],
  [both("Was ist mit Feiertagen und Urlaub?", "What about public holidays and time off?"), both("Gesetzliche Feiertage sind von selbst frei, in Deutschland nach Bundesland, dazu in Österreich, den USA, Indien und den Vereinigten Arabischen Emiraten. Urlaub trägst du mit zwei Klicks ein.", "Public holidays are kept free automatically: in Germany by federal state, and also in Austria, the USA, India and the United Arab Emirates. You can add time off with two clicks.")],
  [both("Wo liegen die Daten meiner Kunden?", "Where is my customers’ data stored?"), both("Auf diesem Server. Es gibt keine Werbung und keine Dienste, die Besucher verfolgen. Einladungen verschickt dein Kalender. Nur wenn du den KI-Assistenten einschaltest, gehen die Nachrichten aus dem Chat an dessen Anbieter Anthropic.", "On this server. There is no advertising and no service that tracks visitors. Your calendar sends the invitations. Only if you switch on the AI assistant are the chat messages sent to its provider, Anthropic.")],
];

export async function generateMetadata({ searchParams }: { searchParams: Promise<{ lang?: string }> }) {
  const t = await getT((await searchParams).lang);
  return { description: t("Termine buchen, direkt aus dem eigenen Kalender (Google oder Outlook)", "Book appointments straight from your own calendar (Google or Outlook)") };
}

export default async function Home({ searchParams }: { searchParams: Promise<{ lang?: string }> }) {
  const { lang } = await searchParams;
  const t = await getT(lang);
  const session = await auth();
  const login = lang ? `/login?lang=${t.lang}` : "/login";
  const start = session ? { href: "/dashboard", label: t("Zum Dashboard", "Go to dashboard") } : { href: login, label: t("Kalender verbinden", "Connect calendar") };
  return (
    <TeamLanguage language={t.language}>
      <main className="app mx-auto max-w-6xl px-5 py-6 sm:px-8">
        <header className="flex items-center justify-between">
          <span className="flex items-center gap-3 font-bold"><Logo /><span className={session ? "max-sm:sr-only" : "max-[24rem]:sr-only"}>Kalenderbuchung</span></span>
          <div className="flex items-center gap-4 sm:gap-5">
            <LanguageLink t={t} path="/" className="link text-sm" />
            <Link href={session ? "/dashboard" : login} className="btn-secondary">{session ? t("Zum Dashboard", "Go to dashboard") : t("Anmelden", "Sign in")}</Link>
          </div>
        </header>

        <section className="grid items-center gap-12 py-16 lg:grid-cols-2 lg:py-28">
          <div>
            <h1 className="text-5xl font-bold leading-[1.02] tracking-tighter sm:text-6xl">{t("Termine buchen, ohne Hin und Her", "Book appointments without the back and forth")}</h1>
            <p className="mt-6 max-w-prose text-lg text-soft">
              {t("Verbinde deinen Google- oder Outlook-Kalender und teile einen Link. Kunden sehen nur Zeiten, in denen du und dein Team wirklich frei sind.", "Connect your Google or Outlook calendar and share a link. Customers only see times when you and your team are really free.")}
            </p>
            <Link href={start.href} className="btn mt-8 min-h-12 px-6 text-base">
              {start.label}
              <Icon name="right" className="h-4 w-4" />
            </Link>
          </div>

          <figure className="rounded-3xl bg-accent p-5 text-on-accent sm:p-8" aria-label={t("Beispiel: Zwei Kalender haben nur um 14 Uhr gemeinsam Zeit", "Example: two calendars are only both free at 14:00")}>
            <div aria-hidden="true">
              <div className="grid grid-cols-8 text-center text-sm font-medium tabular-nums">
                {HOURS.map((h) => <span key={h}>{h}</span>)}
              </div>
              <div className="relative mt-3 space-y-5">
                <span className="absolute inset-y-0 rounded-xl bg-sun" style={{ left: `${(FREE / 8) * 100}%`, width: "12.5%" }} />
                {BUSY.map((row) => (
                  <div key={t(row.who)}>
                    <p className="mb-2 text-sm">{t(row.who)}</p>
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
              <span className="block text-sm text-muted">{t("Für Kunden buchbar", "Bookable for customers")}</span>
              <span className="text-2xl font-bold tabular-nums tracking-tight">{t("14:00 bis 15:00 Uhr", "14:00 to 15:00")}</span>
            </figcaption>
          </figure>
        </section>

        <section className="border-t border-line py-14">
          <h2 className="text-3xl font-bold tracking-tight">{t("In drei Schritten eingerichtet", "Set up in three steps")}</h2>
          <ol className="mt-8 grid gap-x-10 gap-y-8 sm:grid-cols-3">
            {STEPS.map(([title, text], i) => (
              <li key={t(title)}>
                <span className="grid h-10 w-10 place-items-center rounded-full bg-accent font-bold text-on-accent">{i + 1}</span>
                <h3 className="mt-4 text-lg font-bold">{t(title)}</h3>
                <p className="mt-1 text-soft">{t(text)}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="grid items-center gap-x-16 gap-y-10 border-t border-line py-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] lg:py-20">
          <div>
            <h2 className="text-3xl font-bold tracking-tight">{t("So buchen deine Kunden", "How your customers book")}</h2>
            <Points t={t} points={FOR_CUSTOMERS} className="mt-8 grid gap-8" />
          </div>
          <BrandDemo><PhonePage t={t} /></BrandDemo>
        </section>

        <section className="border-t border-line py-14 lg:py-20">
          <h2 className="text-3xl font-bold tracking-tight">{t("Was im Alltag hilft", "Helpful every day")}</h2>
          <Points t={t} points={FEATURES} className="mt-8 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3" />
        </section>

        <section className="grid gap-x-16 gap-y-6 border-t border-line py-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:py-20">
          <h2 className="text-3xl font-bold tracking-tight">{t("Häufige Fragen", "Frequently asked questions")}</h2>
          <div className="divide-y divide-line border-y border-line">
            {QUESTIONS.map(([question, answer]) => (
              <details key={t(question)} className="group">
                <summary className="flex list-none items-center justify-between gap-4 py-4 font-semibold [&::-webkit-details-marker]:hidden">
                  {t(question)}
                  <Icon name="down" className="h-5 w-5 text-muted transition-transform group-open:rotate-180" />
                </summary>
                <p className="max-w-prose pb-5 text-soft">{t(answer)}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="mb-14 rounded-3xl bg-accent px-6 py-12 text-center text-on-accent sm:py-16">
          <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">{t("Ein Link statt fünf E-Mails", "One link instead of five emails")}</h2>
          <p className="mx-auto mt-3 max-w-prose">{t("Kalender verbinden, Terminart anlegen, Link verschicken.", "Connect your calendar, create a type of appointment, send the link.")}</p>
          <Link href={start.href} className="btn-secondary mt-8 min-h-12 px-6 text-base">
            {start.label}
            <Icon name="right" className="h-4 w-4" />
          </Link>
        </section>

        <LegalLinks {...operatorLinks()} voice={voiceOf(t.language, "SIE")} className="border-t border-line py-8" />
      </main>
    </TeamLanguage>
  );
}

const Points = ({ t, points, className }: { t: T; points: Point[]; className: string }) => (
  <ul className={className}>
    {points.map(({ icon, title, text }) => (
      <li key={t(title)} className="flex gap-4">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent-wash text-accent-text"><Icon name={icon} /></span>
        <div>
          <h3 className="font-bold">{t(title)}</h3>
          <p className="mt-1 max-w-prose text-soft">{t(text)}</p>
        </div>
      </li>
    ))}
  </ul>
);
