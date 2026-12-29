import { formatDay } from "@/lib/calendarGrid";
import { formatTime, hourInZone } from "@/lib/zone";

const PARTS = [
  { label: "Vormittag", from: 0, to: 12 },
  { label: "Nachmittag", from: 12, to: 17 },
  { label: "Abend", from: 17, to: 24 },
];

/** Freie Zeiten eines Tages, nach Tageszeit gegliedert. */
export function TimeList({ day, times, timeZone, onPick }: { day: string; times: number[]; timeZone: string; onPick: (start: number) => void }) {
  return (
    <div>
      <h3 className="font-semibold">{formatDay(day)}</h3>
      <div className="mt-3 space-y-4 sm:max-h-[25rem] sm:overflow-y-auto sm:pr-1">
        {PARTS.map((part) => {
          const list = times.filter((ms) => {
            const hour = hourInZone(ms, timeZone);
            return hour >= part.from && hour < part.to;
          });
          if (!list.length) return null;
          return (
            <div key={part.label}>
              <p className="mb-2 text-xs font-medium text-muted">{part.label}</p>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-1">
                {list.map((ms) => (
                  <button key={ms} type="button" className="slot-btn" onClick={() => onPick(ms)}>
                    {formatTime(ms, timeZone)}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
