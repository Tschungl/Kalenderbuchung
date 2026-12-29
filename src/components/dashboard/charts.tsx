import { axisTicks } from "@/lib/chartScale";

const number = (n: number) => n.toLocaleString("de-DE");

/** Rahmen für ein Diagramm mit Überschrift. */
export function ChartCard({ title, empty, className = "", children }: { title: string; empty: boolean; className?: string; children: React.ReactNode }) {
  return (
    <section className={`card ${className}`}>
      <h2 className="font-semibold">{title}</h2>
      {empty ? <p className="mt-3 text-sm text-muted">Noch keine Daten.</p> : <div className="mt-4">{children}</div>}
    </section>
  );
}

/** Waagerechte Balken, größter zuerst, mit der Zahl am Ende. */
export function BarList({ rows }: { rows: { key: string; label: string; value: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.key} className="text-sm">
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate" title={r.label}>{r.label}</span>
            <span className="font-semibold tabular-nums">{number(r.value)}</span>
          </div>
          <span className="mt-1.5 block h-2 rounded-r-full bg-raised">
            <span className="block h-full min-w-0.5 rounded-r-full bg-accent" style={{ width: `${(r.value / max) * 100}%` }} />
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Säulen im Zeitverlauf. Zeiger oder Finger auf einer Säule zeigen den genauen Wert, darunter stehen alle Zahlen als Tabelle. */
export function Columns({ sections, unit, labelEvery }: { sections: { label: string; title: string; count: number }[]; unit: [one: string, many: string]; labelEvery: number }) {
  const ticks = axisTicks(Math.max(...sections.map((s) => s.count)));
  const top = ticks[ticks.length - 1];
  const amount = (n: number) => `${number(n)} ${n === 1 ? unit[0] : unit[1]}`;
  return (
    <>
      <div className="flex gap-2" aria-hidden="true">
        <div className="relative w-8 shrink-0 text-right text-xs tabular-nums text-muted">
          {ticks.map((t) => (
            <span key={t} className="absolute right-0 translate-y-1/2 leading-none" style={{ bottom: `${(t / top) * 100}%` }}>{number(t)}</span>
          ))}
        </div>
        <div className="relative h-44 min-w-0 flex-1">
          {ticks.map((t) => (
            <span key={t} className="absolute inset-x-0 border-t border-line" style={{ bottom: `${(t / top) * 100}%` }} />
          ))}
          <div className="absolute inset-0 flex">
            {sections.map((s) => (
              <div key={s.title} className="chart-column">
                <span className="chart-mark" style={{ height: `${(s.count / top) * 100}%` }} />
                <span className="chart-tip">
                  <strong>{amount(s.count)}</strong>
                  <br />
                  {s.title}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-2 flex pl-10 text-xs text-muted" aria-hidden="true">
        {sections.map((s, i) => (
          <span key={s.title} className="relative h-4 flex-1">
            {/* Von hinten gezählt, damit der neueste Abschnitt immer beschriftet ist */}
            {(sections.length - 1 - i) % labelEvery === 0 && <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap">{s.label}</span>}
          </span>
        ))}
      </div>
      <details className="mt-3 text-sm">
        <summary className="link w-fit">Als Tabelle zeigen</summary>
        <table className="mt-2 w-full max-w-sm">
          <tbody>
            {sections.map((s) => (
              <tr key={s.title} className="border-t border-line">
                <th scope="row" className="py-1.5 text-left font-normal text-soft">{s.title}</th>
                <td className="py-1.5 text-right tabular-nums">{number(s.count)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}

const WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

/** Wochentag × Stunde: je dunkler, desto mehr Termine. */
export function HeatTable({ hours, rows }: { hours: number[]; rows: number[][] }) {
  const max = Math.max(1, ...rows.flat());
  return (
    <>
      <table className="w-full table-fixed border-separate border-spacing-0.5 text-xs">
        <thead>
          <tr>
            <td className="w-7" />
            {hours.map((h, i) => (
              <th key={h} scope="col" className="pb-1 text-center font-normal tabular-nums text-muted">
                {/* Auf dem Handy passen nicht alle Stunden nebeneinander */}
                <span className={hours.length > 12 && i % 2 ? "max-sm:sr-only" : undefined}>{h}</span>
                <span className="sr-only"> Uhr</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, day) => (
            <tr key={day}>
              <th scope="row" className="text-left font-normal text-muted">{WEEKDAYS[day]}</th>
              {row.map((count, i) => (
                <td
                  key={hours[i]}
                  className="heat-cell"
                  title={`${WEEKDAYS[day]}, ${hours[i]} Uhr: ${number(count)} ${count === 1 ? "Termin" : "Termine"}`}
                  style={count ? { backgroundColor: `color-mix(in oklab, var(--color-accent) ${Math.round(12 + (count / max) * 88)}%, var(--color-raised))` } : undefined}
                >
                  <span className="sr-only">{number(count)}</span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 flex items-center gap-2 text-xs text-muted">
        weniger
        <span className="heat-legend" aria-hidden="true" />
        mehr Termine
      </p>
    </>
  );
}
