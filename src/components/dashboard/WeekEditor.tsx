import { useT } from "@/components/TeamLanguage";
import { Icon } from "@/components/ui/Icon";
import type { TimeRange, WeeklyHours } from "@/lib/availability";
import { both } from "@/lib/texts/team";

const DAYS = [
  ["1", both("Montag", "Monday")], ["2", both("Dienstag", "Tuesday")], ["3", both("Mittwoch", "Wednesday")], ["4", both("Donnerstag", "Thursday")],
  ["5", both("Freitag", "Friday")], ["6", both("Samstag", "Saturday")], ["7", both("Sonntag", "Sunday")],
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
  const t = useT();
  return (
    <div className="divide-y divide-line">
      {DAYS.map(([key, label]) => {
        const ranges = weekly[key] ?? [];
        const setDay = (ranges: TimeRange[]) => onChange({ ...weekly, [key]: ranges });
        return (
          <div key={key} className="flex flex-wrap items-start gap-x-4 gap-y-2 py-3">
            <label className="flex h-10 w-36 items-center gap-3 text-sm font-semibold">
              <input type="checkbox" checked={ranges.length > 0} onChange={(e) => setDay(e.target.checked ? [DEFAULT_RANGE] : [])} />
              {t(label)}
            </label>
            {ranges.length ? <Ranges label={t(label)} ranges={ranges} onChange={setDay} /> : <span className="flex h-10 items-center text-sm text-muted">{closed}</span>}
            {key === "1" && ranges.length > 0 && (
              <button type="button" className="link ml-auto h-10 text-sm" onClick={() => onChange({ ...weekly, "2": ranges, "3": ranges, "4": ranges, "5": ranges })}>
                {t("Auf Dienstag bis Freitag übertragen", "Copy to Tuesday to Friday")}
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
  const t = useT();
  const update = (i: number, change: Partial<TimeRange>) => onChange(ranges.map((r, j) => (j === i ? { ...r, ...change } : r)));
  return (
    <div className="space-y-2">
      {ranges.map((r, i) => (
        <div key={i} className="flex items-center gap-1.5 text-sm sm:gap-2">
          <input type="time" aria-label={t(`${label}, Beginn ${i + 1}`, `${label}, start ${i + 1}`)} className="input w-24 sm:w-28" required value={r.start} onChange={(e) => update(i, { start: e.target.value })} />
          {t("bis", "to")}
          <input type="time" aria-label={t(`${label}, Ende ${i + 1}`, `${label}, end ${i + 1}`)} className="input w-24 sm:w-28" required value={r.end} onChange={(e) => update(i, { end: e.target.value })} />
          {ranges.length > 1 && (
            <button type="button" className="btn-icon" aria-label={t(`${label}, Zeit ${i + 1} entfernen`, `${label}, remove time slot ${i + 1}`)} onClick={() => onChange(ranges.filter((_, j) => j !== i))}>
              <Icon name="close" className="h-4 w-4" />
            </button>
          )}
          {i === ranges.length - 1 && ranges.length < 6 && (
            <button type="button" className="btn-icon" aria-label={t(`${label}, weitere Zeit`, `${label}, another time slot`)} title={t("Weitere Zeit, z.B. nach der Mittagspause", "Another time slot, e.g. after lunch")} onClick={() => onChange([...ranges, nextRange(ranges)])}>
              <Icon name="plus" className="h-4 w-4" />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
