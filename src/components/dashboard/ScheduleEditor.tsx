"use client";

import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { Icon } from "@/components/ui/Icon";
import { SaveBar } from "@/components/ui/SaveBar";
import { Select } from "@/components/ui/Select";
import { useZoneOptions } from "@/components/ui/ZoneOptions";
import type { TimeRange, WeeklyHours } from "@/lib/availability";
import type { ActionState } from "@/lib/formAction";
import { dateFormat } from "@/lib/format";
import { HOLIDAY_REGIONS, nextHolidays } from "@/lib/holidays";
import type { Exception } from "@/lib/schedule";

const DAYS = [
  ["1", "Montag"], ["2", "Dienstag"], ["3", "Mittwoch"], ["4", "Donnerstag"],
  ["5", "Freitag"], ["6", "Samstag"], ["7", "Sonntag"],
] as const;
const DEFAULT_RANGE: TimeRange = { start: "09:00", end: "17:00" };

/** Neues Fenster eine Stunde nach dem letzten, z.B. für den Nachmittag */
function nextRange(ranges: TimeRange[]): TimeRange {
  const last = ranges[ranges.length - 1];
  if (!last) return DEFAULT_RANGE;
  const hour = Math.min(22, Number(last.end.slice(0, 2)) + 1);
  const at = (h: number) => `${String(h).padStart(2, "0")}:00`;
  return { start: at(hour), end: at(Math.min(23, hour + 2)) };
}

export function ScheduleEditor({
  action,
  timeZone: savedZone,
  weekly: savedWeekly,
  exceptions: savedExceptions,
  holidays: savedHolidays,
  maxPerDay,
  today,
}: {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  timeZone: string;
  weekly: WeeklyHours;
  exceptions: Exception[];
  /** Region, deren Feiertage frei sind, siehe src/lib/holidays.ts */
  holidays: string | null;
  maxPerDay: number | null;
  today: string;
}) {
  const [weekly, setWeekly] = useState(savedWeekly);
  const [exceptions, setExceptions] = useState(savedExceptions);
  const [timeZone, setTimeZone] = useState(savedZone);
  const [holidays, setHolidays] = useState(savedHolidays ?? "");
  const zones = useZoneOptions(timeZone);
  const setDay = (day: keyof WeeklyHours, ranges: TimeRange[]) => setWeekly((w) => ({ ...w, [day]: ranges }));
  const updateException = (i: number, change: Partial<Exception>) =>
    setExceptions((all) => all.map((e, j) => (j === i ? { ...e, ...change } : e)));

  return (
    <ActionForm action={action} hideMessage className="space-y-6">
      <input type="hidden" name="weekly" value={JSON.stringify(weekly)} />
      <input type="hidden" name="exceptions" value={JSON.stringify(exceptions)} />

      <section className="card space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="section-title">Wochenzeiten</h2>
          <label className="flex items-center gap-2 text-sm text-soft">
            Zeitzone
            <Select className="w-48" name="timeZone" value={timeZone} onPointerDown={zones.open} onFocus={zones.open} onChange={(e) => setTimeZone(e.target.value)}>
              {zones.options}
            </Select>
          </label>
        </div>
        <div className="divide-y divide-line">
          {DAYS.map(([key, label]) => {
            const ranges = weekly[key] ?? [];
            return (
              <div key={key} className="flex flex-wrap items-start gap-x-4 gap-y-2 py-3">
                <label className="flex h-10 w-36 items-center gap-3 text-sm font-semibold">
                  <input type="checkbox" checked={ranges.length > 0} onChange={(e) => setDay(key, e.target.checked ? [DEFAULT_RANGE] : [])} />
                  {label}
                </label>
                {ranges.length ? (
                  <Ranges label={label} ranges={ranges} onChange={(r) => setDay(key, r)} />
                ) : (
                  <span className="flex h-10 items-center text-sm text-muted">nicht verfügbar</span>
                )}
                {key === "1" && ranges.length > 0 && (
                  <button
                    type="button"
                    className="link ml-auto h-10 text-sm"
                    onClick={() => setWeekly((w) => ({ ...w, "2": ranges, "3": ranges, "4": ranges, "5": ranges }))}
                  >
                    Auf Dienstag bis Freitag übertragen
                  </button>
                )}
              </div>
            );
          })}
        </div>
        <div className="border-t border-line pt-5">
          <label className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
            <span className="font-semibold">Höchstens</span>
            <input className="input w-20" type="number" name="maxPerDay" min={1} max={100} defaultValue={maxPerDay ?? ""} />
            <span className="font-semibold">Termine pro Tag</span>
          </label>
          <p className="hint">Zählt über alle Meeting-Typen hinweg. Leer lassen für beliebig viele.</p>
        </div>
      </section>

      <section className="card space-y-4">
        <div>
          <h2 className="section-title">Feiertage, Urlaub und Ausnahmen</h2>
          <p className="mt-1 text-sm text-soft">Gilt an diesen Tagen statt der Wochenzeiten.</p>
        </div>
        <div>
          <label className="label" htmlFor="holidays">Gesetzliche Feiertage</label>
          <Select className="max-w-72" id="holidays" name="holidays" value={holidays} onChange={(e) => setHolidays(e.target.value)}>
            <option value="">Nicht berücksichtigen</option>
            {Object.entries(HOLIDAY_REGIONS).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
          </Select>
          {holidays && <NextHolidays region={holidays} today={today} />}
        </div>
        {exceptions.map((e, i) => (
          <div key={i} className="flex flex-wrap items-start gap-x-4 gap-y-3 rounded-xl bg-raised p-3">
            <div className="flex items-center gap-2 text-sm">
              <input
                type="date"
                aria-label="Erster Tag"
                className="input w-auto"
                min={today}
                required
                value={e.from}
                onChange={(ev) => updateException(i, { from: ev.target.value, to: ev.target.value > e.to ? ev.target.value : e.to })}
              />
              bis
              <input type="date" aria-label="Letzter Tag" className="input w-auto" min={e.from} required value={e.to} onChange={(ev) => updateException(i, { to: ev.target.value })} />
            </div>
            <Select
              className="w-44"
              aria-label="Art der Ausnahme"
              value={e.intervals.length ? "zeiten" : "frei"}
              onChange={(ev) => updateException(i, { intervals: ev.target.value === "zeiten" ? [DEFAULT_RANGE] : [] })}
            >
              <option value="frei">Nicht verfügbar</option>
              <option value="zeiten">Andere Zeiten</option>
            </Select>
            {e.intervals.length > 0 && <Ranges label="Ausnahme" ranges={e.intervals} onChange={(intervals) => updateException(i, { intervals })} />}
            <button type="button" className="btn-icon ml-auto" aria-label="Ausnahme entfernen" onClick={() => setExceptions((all) => all.filter((_, j) => j !== i))}>
              <Icon name="close" className="h-4 w-4" />
            </button>
          </div>
        ))}
        <button type="button" className="btn-secondary" onClick={() => setExceptions((all) => [...all, { from: today, to: today, intervals: [] }])}>
          <Icon name="plus" className="h-4 w-4" />
          Ausnahme hinzufügen
        </button>
      </section>

      <SaveBar>
        <SubmitButton busy="Wird gespeichert…">Verfügbarkeit speichern</SubmitButton>
      </SaveBar>
    </ActionForm>
  );
}

const DAY = dateFormat("de-DE", { weekday: "short", day: "numeric", month: "long", timeZone: "UTC" });

function NextHolidays({ region, today }: { region: string; today: string }) {
  const days = nextHolidays(region, today, 3).map((h) => `${DAY.format(new Date(`${h.date}T12:00:00Z`))} (${h.name})`);
  return (
    <p className="hint">
      An diesen Tagen kann dich niemand buchen, als nächstes am {days.join(", ")}. Arbeitest du doch, trage den Tag unten mit anderen Zeiten ein.
    </p>
  );
}

function Ranges({ label, ranges, onChange }: { label: string; ranges: TimeRange[]; onChange: (ranges: TimeRange[]) => void }) {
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
