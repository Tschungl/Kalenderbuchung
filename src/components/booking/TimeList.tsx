import { formatDay } from "@/lib/calendarGrid";
import { formatTime, hourInZone } from "@/lib/zone";
import { useTexts } from "./VoiceProvider";

const PARTS = [
  { name: "morning", from: 0, to: 12 },
  { name: "afternoon", from: 12, to: 17 },
  { name: "evening", from: 17, to: 24 },
] as const;

type Props = {
  day: string;
  times: number[];
  /** Freie Plätze zu einer Zeit, nur bei Gruppen */
  seatsAt: (start: number) => number | undefined;
  timeZone: string;
  onPick: (start: number) => void;
};

/** Freie Zeiten eines Tages, nach Tageszeit gegliedert. */
export function TimeList({ day, times, seatsAt, timeZone, onPick }: Props) {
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
                {list.map((ms) => {
                  const seats = seatsAt(ms);
                  return (
                    <button key={ms} type="button" className="slot-btn" onClick={() => onPick(ms)}>
                      {formatTime(ms, timeZone)}
                      {seats !== undefined && <span className="slot-seats"> {tx.freePlaces(seats)}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
