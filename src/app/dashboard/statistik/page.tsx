import Link from "next/link";
import { nowMs } from "@/lib/clock";
import { db } from "@/lib/db";
import { requireMember } from "@/lib/session";
import { computeStats } from "@/lib/stats";

const RANGES = { "30": "30 Tage", "90": "90 Tage", "365": "12 Monate" } as const;
const pct = (n: number) => `${Math.round(n * 100)} %`;

export const metadata = { title: "Statistik" };

export default async function StatsPage({ searchParams }: { searchParams: Promise<{ tage?: string }> }) {
  const { org, user } = await requireMember();
  const { tage = "30" } = await searchParams;
  const days = tage in RANGES ? Number(tage) : 30;
  const since = new Date(nowMs() - days * 86400_000);

  const [bookings, negotiations, eventTypes, members] = await Promise.all([
    db.booking.findMany({
      where: { organizationId: org.id, createdAt: { gte: since } },
      select: { id: true, status: true, startTime: true, eventTypeId: true, hostId: true, rescheduledFromId: true },
    }),
    db.negotiation.findMany({ where: { organizationId: org.id, createdAt: { gte: since } }, select: { status: true } }),
    db.eventType.findMany({ where: { organizationId: org.id }, select: { id: true, title: true } }),
    db.user.findMany({ where: { memberships: { some: { organizationId: org.id } } }, select: { id: true, name: true, email: true } }),
  ]);
  const etNames = new Map(eventTypes.map((e) => [e.id, e.title]));
  const s = computeStats(bookings, negotiations, user.timeZone);
  const etName = (id: string) => etNames.get(id) ?? "Gelöschter Meeting-Typ";
  const hostName = (id: string) => {
    const m = members.find((u) => u.id === id);
    return m?.name ?? m?.email ?? "Ehemaliges Mitglied";
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">Statistik</h1>
        <div className="flex gap-2 text-sm">
          {Object.entries(RANGES).map(([k, label]) => (
            <Link
              key={k}
              href={`/dashboard/statistik?tage=${k}`}
              className={`rounded-lg px-3 py-1.5 ${String(days) === k ? "bg-ink text-surface" : "border border-line-strong bg-surface"}`}
            >
              {label}
            </Link>
          ))}
        </div>
      </div>
      <p className="text-sm text-muted">Buchungen, die in diesem Zeitraum eingegangen sind.</p>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Gebucht" value={s.booked} />
        <Tile label="Abgesagt" value={s.cancelled} hint={`${pct(s.cancelRate)} der Buchungen`} />
        <Tile label="Verschoben" value={s.rescheduled} />
        <Tile
          label="KI-Verhandlungen"
          value={s.negotiations.total}
          hint={s.negotiations.total ? `${pct(s.negotiations.successRate)} gebucht · ${s.negotiations.waiting} warten` : undefined}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Bars title="Nach Meeting-Typ" rows={s.byEventType.map(([id, v]) => ({ label: etName(id), value: v }))} />
        <Bars title="Nach Gastgeber" rows={s.byHost.map(([id, v]) => ({ label: hostName(id), value: v }))} />
        <Bars title="Nach Wochentag" rows={s.byWeekday} />
        <Bars title="Nach Uhrzeit" rows={s.byHour} />
      </div>
    </div>
  );
}

function Tile({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <div className="card">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 text-4xl font-bold tracking-tight tabular-nums">{value.toLocaleString("de-DE")}</p>
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
}

function Bars({ title, rows }: { title: string; rows: { label: string; value: number }[]; }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <section className="card space-y-3">
      <h2 className="font-semibold">{title}</h2>
      {rows.every((r) => r.value === 0) ? (
        <p className="text-sm text-muted">Noch keine Daten.</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.label} className="grid grid-cols-[8rem_1fr_3rem] items-center gap-3 text-sm">
              <span className="truncate text-soft">{r.label}</span>
              <span className="h-2.5 rounded-full bg-raised">
                <span className="block h-full rounded-full bg-accent" style={{ width: `${(r.value / max) * 100}%` }} />
              </span>
              <span className="text-right tabular-nums">{r.value.toLocaleString("de-DE")}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
