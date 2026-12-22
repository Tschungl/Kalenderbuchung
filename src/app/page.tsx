import Link from "next/link";
import { auth } from "@/auth";
import { Icon } from "@/components/ui/Icon";
import { Logo } from "@/components/ui/Logo";

const BUSY = [
  { who: "Kalender von Anna", blocks: [[0, 2], [3, 2], [7, 1]] },
  { who: "Kalender von Jonas", blocks: [[1, 3], [6, 2]] },
];
const HOURS = ["9", "10", "11", "12", "13", "14", "15", "16"];
/** Stunde, in der beide frei haben */
const FREE = 5;

export default async function Home() {
  const session = await auth();
  return (
    <main className="mx-auto max-w-6xl px-5 py-6 sm:px-8">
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

      <section className="grid gap-8 border-t border-line py-12 sm:grid-cols-3">
        <Point title="Im Team buchbar">Alle zusammen, reihum oder einzeln. Belegte Zeiten aus Google und Outlook werden gemeinsam geprüft.</Point>
        <Point title="Keine Zeit passt?">Kunden schreiben, wann sie können. Der Assistent sucht eine Alternative oder fragt bei dir nach.</Point>
        <Point title="In eurem Aussehen">Farbe, Logo, Schrift und eigene Domain. Einbetten auf der Webseite geht mit zwei Zeilen Code.</Point>
      </section>
    </main>
  );
}

function Point({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h2 className="section-title">{title}</h2>
      <p className="mt-2 text-soft">{children}</p>
    </div>
  );
}
