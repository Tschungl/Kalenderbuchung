import { Icon } from "@/components/ui/Icon";
import { formatDay, formatMonth, monthGrid } from "@/lib/calendarGrid";

const WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

export function MonthCalendar({
  month,
  today,
  freeDays,
  selectedDay,
  loading,
  canGoBack,
  canGoForward,
  onMonth,
  onDay,
}: {
  /** null, solange der Browser das Datum noch nicht kennt */
  month: string | null;
  today: string | null;
  freeDays: Map<string, number[]>;
  selectedDay: string | null;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  onMonth: (delta: 1 | -1) => void;
  onDay: (day: string) => void;
}) {
  return (
    <div aria-busy={loading}>
      <div className="mb-3 flex items-center justify-between">
        {month ? <p className="font-semibold" aria-live="polite">{formatMonth(month)}</p> : <div className="skeleton h-5 w-32" />}
        <div className="flex">
          <button type="button" className="btn-icon" aria-label="Vorheriger Monat" disabled={!canGoBack} onClick={() => onMonth(-1)}>
            <Icon name="left" />
          </button>
          <button type="button" className="btn-icon" aria-label="Nächster Monat" disabled={!canGoForward} onClick={() => onMonth(1)}>
            <Icon name="right" />
          </button>
        </div>
      </div>
      <div className="grid grid-cols-7 gap-1">
        {WEEKDAYS.map((d) => (
          <span key={d} className="pb-1 text-center text-xs font-medium text-muted" aria-hidden="true">{d}</span>
        ))}
        {month
          ? monthGrid(month).map((day, i) => {
              if (!day) return <span key={i} />;
              const count = freeDays.get(day)?.length ?? 0;
              const classes = ["day-btn", count && "is-free", day === selectedDay && "is-selected", day === today && "is-today"];
              return (
                <button
                  key={day}
                  type="button"
                  className={classes.filter(Boolean).join(" ")}
                  disabled={!count}
                  aria-pressed={day === selectedDay}
                  aria-label={`${formatDay(day)}, ${count ? `${count} freie Zeiten` : "nichts frei"}`}
                  onClick={() => onDay(day)}
                >
                  {Number(day.slice(8))}
                </button>
              );
            })
          : Array.from({ length: 35 }, (_, i) => <span key={i} className="skeleton h-[2.875rem]" />)}
      </div>
    </div>
  );
}
