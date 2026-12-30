import { Icon } from "@/components/ui/Icon";
import { formatDay, formatMonth, formatView, monthOf } from "@/lib/calendarGrid";
import { useTexts } from "./VoiceProvider";

export function MonthCalendar({
  month,
  days,
  today,
  freeDays,
  selectedDay,
  loading,
  onBack,
  onForward,
  onDay,
}: {
  month: string;
  /** Aus `monthView` */
  days: (string | null)[];
  today: string;
  freeDays: Map<string, number[]>;
  selectedDay?: string;
  loading: boolean;
  /** Fehlt, wenn es dort nichts gibt */
  onBack?: () => void;
  onForward?: () => void;
  onDay: (day: string) => void;
}) {
  const tx = useTexts();
  return (
    <div aria-busy={loading}>
      <div className="mb-3 flex items-center justify-between">
        <p className="font-semibold" aria-live="polite">{formatView(month, days, tx.locale)}</p>
        <div className="flex">
          <button type="button" className="btn-icon" aria-label={tx.previousMonth} disabled={!onBack} onClick={onBack}>
            <Icon name="left" />
          </button>
          <button type="button" className="btn-icon" aria-label={tx.nextMonth} disabled={!onForward} onClick={onForward}>
            <Icon name="right" />
          </button>
        </div>
      </div>
      <div className="grid grid-cols-7 gap-1">
        {tx.weekdays.map((d) => (
          <span key={d} className="pb-1 text-center text-xs font-medium text-muted" aria-hidden="true">{d}</span>
        ))}
        {days.map((day, i) => {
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
              data-month={day.endsWith("-01") && monthOf(day) !== month ? formatMonth(monthOf(day), tx.locale).slice(0, 3) : undefined}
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
