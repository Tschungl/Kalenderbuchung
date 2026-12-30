import { BarList, ChartCard, Columns, HeatTable } from "@/components/dashboard/charts";
import { WarmLink } from "@/components/ui/WarmLink";
import { db } from "@/lib/db";
import { negotiationAvailable } from "@/lib/negotiation/agent";
import { requireMember } from "@/lib/session";
import { PERIODS, loadStats, type PeriodKey } from "@/lib/stats";

const pct = (n: number) => `${Math.round(n * 100)} %`;
const BEFORE: Record<PeriodKey, string> = { "30": "zu den 30 Tagen davor", "84": "zu den 12 Wochen davor", "365": "zum Vorjahr" };
const SECTION: Record<PeriodKey, string> = { "30": "Buchungen pro Tag", "84": "Buchungen pro Woche", "365": "Buchungen pro Monat" };

export const metadata = { title: "Statistik" };

export default async function StatsPage({ searchParams }: { searchParams: Promise<{ tage?: string }> }) {
  const { org, user } = await requireMember();
  const { tage = "30" } = await searchParams;
  const period = (tage in PERIODS ? tage : "30") as PeriodKey;

  const [s, eventTypes, members] = await Promise.all([
    loadStats(org.id, period, user.timeZone),
    db.eventType.findMany({ where: { organizationId: org.id }, select: { id: true, title: true } }),
    db.user.findMany({ where: { memberships: { some: { organizationId: org.id } } }, select: { id: true, name: true, email: true } }),
  ]);
  const titles = new Map(eventTypes.map((e) => [e.id, e.title]));
  const names = new Map(members.map((m) => [m.id, m.name ?? m.email]));
  const change = s.bookedBefore ? (s.booked - s.bookedBefore) / s.bookedBefore : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">Statistik</h1>
        <nav aria-label="Zeitraum" className="flex gap-2 text-sm">
          {Object.entries(PERIODS).map(([key, label]) => (
            <WarmLink
              key={key}
              href={`/dashboard/statistik?tage=${key}`}
              aria-current={period === key ? "page" : undefined}
              className={`rounded-lg px-3 py-1.5 ${period === key ? "bg-ink text-surface" : "border border-line-strong bg-surface hover:border-muted"}`}
            >
              {label}
            </WarmLink>
          ))}
        </nav>
      </div>
      <p className="text-sm text-muted">Gezählt werden Buchungen, die in diesem Zeitraum eingegangen sind.</p>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-3 sm:gap-4">
        <Tile
          label="Gebucht"
          value={s.booked}
          hint={change === null ? undefined : `${change >= 0 ? "+" : "−"}${pct(Math.abs(change))} ${BEFORE[period]}`}
          good={!!change && change > 0}
        />
        <Tile label="Abgesagt" value={s.cancelled} hint={s.booked ? `${pct(s.cancelRate)} der Buchungen` : undefined} />
        <Tile label="Verschoben" value={s.rescheduled} />
        {s.missed > 0 && <Tile label="Nicht erschienen" value={s.missed} hint={`${pct(s.missedRate)} der Termine, die schon waren`} />}
        {(negotiationAvailable() || s.negotiations.total > 0) && (
          <Tile
            label="Gespräche mit dem Assistenten"
            value={s.negotiations.total}
            hint={s.negotiations.total ? `${pct(s.negotiations.booked / s.negotiations.total)} gebucht, ${s.negotiations.waiting} warten auf Freigabe` : undefined}
          />
        )}
      </div>

      <ChartCard title={SECTION[period]} empty={!s.booked}>
        <Columns sections={s.timeline} unit={["Buchung", "Buchungen"]} labelEvery={{ "30": 7, "84": 3, "365": 1 }[period]} />
      </ChartCard>

      <div className="grid gap-6 lg:grid-cols-2">
        <ChartCard title="Nach Meeting-Typ" empty={!s.byEventType.length}>
          <BarList rows={s.byEventType.map(([id, value]) => ({ key: id, label: titles.get(id) ?? "Gelöschter Meeting-Typ", value }))} />
        </ChartCard>
        <ChartCard title="Nach Gastgeber" empty={!s.byHost.length}>
          <BarList rows={s.byHost.map(([id, value]) => ({ key: id, label: names.get(id) ?? "Ehemaliges Mitglied", value }))} />
        </ChartCard>
        <ChartCard title="Beliebte Zeiten" empty={!s.busyTimes.hours.length} className="lg:col-span-2">
          <HeatTable {...s.busyTimes} />
        </ChartCard>
      </div>
    </div>
  );
}

function Tile({ label, value, hint, good }: { label: string; value: number; hint?: string; good?: boolean }) {
  return (
    // Auf dem Handy stehen zwei nebeneinander. Bleibt eine übrig, füllt sie die Zeile.
    <div className="card max-sm:p-4 max-sm:last:odd:col-span-full">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 text-3xl font-bold tracking-tight sm:text-4xl">{value.toLocaleString("de-DE")}</p>
      {hint && <p className={`mt-1 text-xs ${good ? "font-medium text-good" : "text-muted"}`}>{hint}</p>}
    </div>
  );
}
