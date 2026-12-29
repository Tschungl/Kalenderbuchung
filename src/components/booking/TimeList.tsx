import { formatDay } from "@/lib/calendarGrid";
import { formatTime, hourInZone } from "@/lib/zone";
import { useTexts } from "./VoiceProvider";

const PARTS = [
  { name: "morning", from: 0, to: 12 },
  { name: "afternoon", from: 12, to: 17 },
  { name: "evening", from: 17, to: 24 },
] as const;

/** Freie Zeiten eines Tages, nach Tageszeit gegliedert. */
export function TimeList({ day, times, timeZone, onPick }: { day: string; times: number[]; timeZone: string; onPick: (start: number) => void }) {
  const tx = useTexts();
  return (
    <div>
      <h3 className="font-semibold">{formatDay(day, tx.locale)}</h3>
      <div className="time-list mt-3 space-y-4">
        {PARTS.map((part) => {
          const list = times.filter((ms) => {
            const hour = hourInZone(ms, timeZone);
            return hour >= part.from && hour < part.to;
          });
          if (!list.length) return null;
          return (
            <div key={part.name}>
              <p className="mb-2 text-xs font-medium text-muted">{tx[part.name]}</p>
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
