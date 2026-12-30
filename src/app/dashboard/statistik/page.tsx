import { BarList, ChartCard, Columns, HeatTable } from "@/components/dashboard/charts";
import { WarmLink } from "@/components/ui/WarmLink";
import { db } from "@/lib/db";
import { negotiationAvailable } from "@/lib/negotiation/agent";
import { requireMember } from "@/lib/session";
import { PERIODS, loadStats, type PeriodKey } from "@/lib/stats";
import { getT, pageTitle } from "@/lib/teamLanguage";
import { both, type Both, type T } from "@/lib/texts/team";

const pct = (n: number, t: T) => `${Math.round(n * 100)}${t(" %", "%")}`;
const BEFORE: Record<PeriodKey, Both> = { "30": both("zu den 30 Tagen davor", "on the previous 30 days"), "84": both("zu den 12 Wochen davor", "on the previous 12 weeks"), "365": both("zum Vorjahr", "on the previous year") };
const SECTION: Record<PeriodKey, Both> = { "30": both("Buchungen pro Tag", "Bookings per day"), "84": both("Buchungen pro Woche", "Bookings per week"), "365": both("Buchungen pro Monat", "Bookings per month") };

export const generateMetadata = pageTitle("Statistik", "Statistics");

export default async function StatsPage({ searchParams }: { searchParams: Promise<{ tage?: string }> }) {
  const t = await getT();
  const { org, user } = await requireMember();
  const { tage = "30" } = await searchParams;
  const period = (tage in PERIODS ? tage : "30") as PeriodKey;

  const [s, eventTypes, members] = await Promise.all([
    loadStats(org.id, period, user.timeZone, t),
    db.eventType.findMany({ where: { organizationId: org.id }, select: { id: true, title: true } }),
    db.user.findMany({ where: { memberships: { some: { organizationId: org.id } } }, select: { id: true, name: true, email: true } }),
  ]);
  const titles = new Map(eventTypes.map((e) => [e.id, e.title]));
  const names = new Map(members.map((m) => [m.id, m.name ?? m.email]));
  const change = s.bookedBefore ? (s.booked - s.bookedBefore) / s.bookedBefore : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">{t("Statistik", "Statistics")}</h1>
        <nav aria-label={t("Zeitraum", "Period")} className="flex gap-2 text-sm">
          {Object.entries(PERIODS).map(([key, label]) => (
            <WarmLink
              key={key}
              href={`/dashboard/statistik?tage=${key}`}
              aria-current={period === key ? "page" : undefined}
              className={`rounded-lg px-3 py-1.5 ${period === key ? "bg-ink text-surface" : "border border-line-strong bg-surface hover:border-muted"}`}
            >
              {t(label)}
            </WarmLink>
          ))}
        </nav>
      </div>
      <p className="text-sm text-muted">{t("Gezählt werden Buchungen, die in diesem Zeitraum eingegangen sind.", "Bookings received during this period are counted.")}</p>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-3 sm:gap-4">
        <Tile
          label={t("Gebucht", "Booked")}
          value={s.booked}
          hint={change === null ? undefined : `${change >= 0 ? "+" : "−"}${pct(Math.abs(change), t)} ${t(BEFORE[period])}`}
          good={!!change && change > 0}
        />
        <Tile label={t("Abgesagt", "Cancelled")} value={s.cancelled} hint={s.booked ? t(`${pct(s.cancelRate, t)} der Buchungen`, `${pct(s.cancelRate, t)} of bookings`) : undefined} />
        <Tile label={t("Verschoben", "Rescheduled")} value={s.rescheduled} />
        {s.missed > 0 && <Tile label={t("Nicht erschienen", "No-shows")} value={s.missed} hint={t(`${pct(s.missedRate, t)} der Termine, die schon waren`, `${pct(s.missedRate, t)} of past appointments`)} />}
        {(negotiationAvailable() || s.negotiations.total > 0) && (
          <Tile
            label={t("Gespräche mit dem Assistenten", "Conversations with the assistant")}
            value={s.negotiations.total}
            hint={s.negotiations.total ? t(`${pct(s.negotiations.booked / s.negotiations.total, t)} gebucht, ${s.negotiations.waiting} warten auf Freigabe`, `${pct(s.negotiations.booked / s.negotiations.total, t)} booked, ${s.negotiations.waiting} waiting for approval`) : undefined}
          />
        )}
      </div>

      <ChartCard title={t(SECTION[period])} empty={!s.booked}>
        <Columns sections={s.timeline} unit={[t("Buchung", "booking"), t("Buchungen", "bookings")]} labelEvery={{ "30": 7, "84": 3, "365": 1 }[period]} />
      </ChartCard>

      <div className="grid gap-6 lg:grid-cols-2">
        <ChartCard title={t("Nach Meeting-Typ", "By meeting type")} empty={!s.byEventType.length}>
          <BarList rows={s.byEventType.map(([id, value]) => ({ key: id, label: titles.get(id) ?? t("Gelöschter Meeting-Typ", "Deleted meeting type"), value }))} />
        </ChartCard>
        <ChartCard title={t("Nach Gastgeber", "By host")} empty={!s.byHost.length}>
          <BarList rows={s.byHost.map(([id, value]) => ({ key: id, label: names.get(id) ?? t("Ehemaliges Mitglied", "Former member"), value }))} />
        </ChartCard>
        <ChartCard title={t("Beliebte Zeiten", "Popular times")} empty={!s.busyTimes.hours.length} className="lg:col-span-2">
          <HeatTable {...s.busyTimes} />
        </ChartCard>
      </div>
    </div>
  );
}

async function Tile({ label, value, hint, good }: { label: string; value: number; hint?: string; good?: boolean }) {
  const t = await getT();
  return (
    // Auf dem Handy stehen zwei nebeneinander. Bleibt eine übrig, füllt sie die Zeile.
    <div className="card max-sm:p-4 max-sm:last:odd:col-span-full">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 text-3xl font-bold tracking-tight sm:text-4xl">{value.toLocaleString(t.locale)}</p>
      {hint && <p className={`mt-1 text-xs ${good ? "font-medium text-good" : "text-muted"}`}>{hint}</p>}
    </div>
  );
}
