import { Icon } from "@/components/ui/Icon";
import { formatDay, formatMonth, monthGrid } from "@/lib/calendarGrid";
import { useTexts } from "./VoiceProvider";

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
  month: string;
  today: string;
  freeDays: Map<string, number[]>;
  selectedDay?: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  onMonth: (delta: 1 | -1) => void;
  onDay: (day: string) => void;
}) {
  const tx = useTexts();
  return (
    <div aria-busy={loading}>
      <div className="mb-3 flex items-center justify-between">
        <p className="font-semibold" aria-live="polite">{formatMonth(month, tx.locale)}</p>
        <div className="flex">
          <button type="button" className="btn-icon" aria-label={tx.previousMonth} disabled={!canGoBack} onClick={() => onMonth(-1)}>
            <Icon name="left" />
          </button>
          <button type="button" className="btn-icon" aria-label={tx.nextMonth} disabled={!canGoForward} onClick={() => onMonth(1)}>
            <Icon name="right" />
          </button>
        </div>
      </div>
      <div className="grid grid-cols-7 gap-1">
        {tx.weekdays.map((d) => (
          <span key={d} className="pb-1 text-center text-xs font-medium text-muted" aria-hidden="true">{d}</span>
        ))}
        {monthGrid(month).map((day, i) => {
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
              aria-label={`${formatDay(day, tx.locale)}, ${tx.freeTimes(count)}`}
              onClick={() => onDay(day)}
            >
              {Number(day.slice(8))}
            </button>
          );
        })}
      </div>
    </div>
  );
}
