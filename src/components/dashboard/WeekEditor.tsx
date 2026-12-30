import { Icon } from "@/components/ui/Icon";
import type { TimeRange, WeeklyHours } from "@/lib/availability";

const DAYS = [
  ["1", "Montag"], ["2", "Dienstag"], ["3", "Mittwoch"], ["4", "Donnerstag"],
  ["5", "Freitag"], ["6", "Samstag"], ["7", "Sonntag"],
] as const;
export const DEFAULT_RANGE: TimeRange = { start: "09:00", end: "17:00" };

/** Neues Fenster eine Stunde nach dem letzten, z.B. für den Nachmittag */
function nextRange(ranges: TimeRange[]): TimeRange {
  const last = ranges[ranges.length - 1];
  if (!last) return DEFAULT_RANGE;
  const hour = Math.min(22, Number(last.end.slice(0, 2)) + 1);
  const at = (h: number) => `${String(h).padStart(2, "0")}:00`;
  return { start: at(hour), end: at(Math.min(23, hour + 2)) };
}

/** Uhrzeiten je Wochentag */
export function WeekEditor({ weekly, onChange, closed }: { weekly: WeeklyHours; onChange: (weekly: WeeklyHours) => void; /** Steht an Tagen ohne Zeiten */ closed: string }) {
  return (
    <div className="divide-y divide-line">
      {DAYS.map(([key, label]) => {
        const ranges = weekly[key] ?? [];
        const setDay = (ranges: TimeRange[]) => onChange({ ...weekly, [key]: ranges });
        return (
          <div key={key} className="flex flex-wrap items-start gap-x-4 gap-y-2 py-3">
            <label className="flex h-10 w-36 items-center gap-3 text-sm font-semibold">
              <input type="checkbox" checked={ranges.length > 0} onChange={(e) => setDay(e.target.checked ? [DEFAULT_RANGE] : [])} />
              {label}
            </label>
            {ranges.length ? <Ranges label={label} ranges={ranges} onChange={setDay} /> : <span className="flex h-10 items-center text-sm text-muted">{closed}</span>}
            {key === "1" && ranges.length > 0 && (
              <button type="button" className="link ml-auto h-10 text-sm" onClick={() => onChange({ ...weekly, "2": ranges, "3": ranges, "4": ranges, "5": ranges })}>
                Auf Dienstag bis Freitag übertragen
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Ein oder mehrere Zeitfenster an einem Tag */
export function Ranges({ label, ranges, onChange }: { label: string; ranges: TimeRange[]; onChange: (ranges: TimeRange[]) => void }) {
  const update = (i: number, change: Partial<TimeRange>) => onChange(ranges.map((r, j) => (j === i ? { ...r, ...change } : r)));
  return (
    <div className="space-y-2">
      {ranges.map((r, i) => (
        <div key={i} className="flex items-center gap-1.5 text-sm sm:gap-2">
          <input type="time" aria-label={`${label}, Beginn ${i + 1}`} className="input w-24 sm:w-28" required value={r.start} onChange={(e) => update(i, { start: e.target.value })} />
          bis
          <input type="time" aria-label={`${label}, Ende ${i + 1}`} className="input w-24 sm:w-28" required value={r.end} onChange={(e) => update(i, { end: e.target.value })} />
          {ranges.length > 1 && (
            <button type="button" className="btn-icon" aria-label={`${label}, Zeit ${i + 1} entfernen`} onClick={() => onChange(ranges.filter((_, j) => j !== i))}>
              <Icon name="close" className="h-4 w-4" />
            </button>
          )}
          {i === ranges.length - 1 && ranges.length < 6 && (
            <button type="button" className="btn-icon" aria-label={`${label}, weitere Zeit`} title="Weitere Zeit, z.B. nach der Mittagspause" onClick={() => onChange([...ranges, nextRange(ranges)])}>
              <Icon name="plus" className="h-4 w-4" />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
