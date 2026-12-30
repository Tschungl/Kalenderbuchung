"use client";

import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { Icon } from "@/components/ui/Icon";
import { SaveBar } from "@/components/ui/SaveBar";
import { Select } from "@/components/ui/Select";
import { WarmLink } from "@/components/ui/WarmLink";
import { useZoneOptions } from "@/components/ui/ZoneOptions";
import type { WeeklyHours } from "@/lib/availability";
import type { ActionState } from "@/lib/formAction";
import { dateFormat } from "@/lib/format";
import { HOLIDAY_REGIONS, holidayNote, nextHolidays } from "@/lib/holidays";
import type { Exception } from "@/lib/schedule";
import { DEFAULT_RANGE, Ranges, WeekEditor } from "./WeekEditor";

export function ScheduleEditor({
  action,
  timeZone: savedZone,
  weekly: savedWeekly,
  exceptions: savedExceptions,
  holidays: savedHolidays,
  maxPerDay,
  today,
  version,
  appointments,
}: {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  timeZone: string;
  weekly: WeeklyHours;
  exceptions: Exception[];
  /** Region, deren Feiertage frei sind, siehe src/lib/holidays.ts */
  holidays: string | null;
  maxPerDay: number | null;
  today: string;
  /** Stand der gespeicherten Verfügbarkeit, siehe saveSchedule */
  version?: string;
  /** Gespeicherte Ausnahmen, in denen trotzdem noch Termine stehen */
  appointments: { from: string; to: string; open: number; href: string }[];
}) {
  const [weekly, setWeekly] = useState(savedWeekly);
  const [exceptions, setExceptions] = useState(savedExceptions);
  const [timeZone, setTimeZone] = useState(savedZone);
  const [holidays, setHolidays] = useState(savedHolidays ?? "");
  const zones = useZoneOptions(timeZone);
  const updateException = (i: number, change: Partial<Exception>) =>
    setExceptions((all) => all.map((e, j) => (j === i ? { ...e, ...change } : e)));

  return (
    <ActionForm action={action} hideMessage className="space-y-6">
      <input type="hidden" name="weekly" value={JSON.stringify(weekly)} />
      <input type="hidden" name="exceptions" value={JSON.stringify(exceptions)} />
      <input type="hidden" name="version" value={version ?? ""} />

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
        <WeekEditor weekly={weekly} onChange={setWeekly} closed="nicht verfügbar" />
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
          <Select className="max-w-96" id="holidays" name="holidays" value={holidays} onChange={(e) => setHolidays(e.target.value)}>
            <option value="">Nicht berücksichtigen</option>
            <RegionGroup label="Deutschland" codes={REGIONS.filter((code) => code.startsWith("DE"))} />
            <RegionGroup label="Weitere Länder" codes={REGIONS.filter((code) => !code.startsWith("DE"))} />
          </Select>
          {holidays && <NextHolidays region={holidays} today={today} />}
        </div>
        {exceptions.map((e, i) => (
          <div key={i} className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl bg-raised p-3">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <input
                type="date"
                aria-label="Erster Tag"
                className="input w-auto"
                min={today}
                required
                value={e.from}
                onChange={(ev) => updateException(i, { from: ev.target.value, to: ev.target.value > e.to ? ev.target.value : e.to })}
              />
              <span className="flex items-center gap-2">
                bis
                <input type="date" aria-label="Letzter Tag" className="input w-auto" min={e.from} required value={e.to} onChange={(ev) => updateException(i, { to: ev.target.value })} />
              </span>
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
            {e.intervals.length === 0 && <Remaining {...appointments.find((a) => a.from === e.from && a.to === e.to)} />}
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

function Remaining({ open, href }: { open?: number; href?: string }) {
  if (!href) return null;
  return (
    <p className="flex basis-full flex-wrap gap-x-2 text-sm">
      <span>Du hast in dieser Zeit noch {open === 1 ? "einen Termin" : `${open} Termine`}.</span>
      <WarmLink href={href} className="link">Übergeben oder absagen</WarmLink>
    </p>
  );
}

const REGIONS = Object.keys(HOLIDAY_REGIONS);

function RegionGroup({ label, codes }: { label: string; codes: string[] }) {
  return <optgroup label={label}>{codes.map((code) => <option key={code} value={code}>{HOLIDAY_REGIONS[code]}</option>)}</optgroup>;
}

const DAY = dateFormat("de-DE", { weekday: "short", day: "numeric", month: "long", timeZone: "UTC" });

function NextHolidays({ region, today }: { region: string; today: string }) {
  const days = nextHolidays(region, today, 3).map((h) => `${DAY.format(new Date(`${h.date}T12:00:00Z`))} (${h.name})`);
  const note = holidayNote(region);
  return (
    <>
      <p className="hint">
        An diesen Tagen kann dich niemand buchen, als nächstes am {days.join(", ")}. Arbeitest du doch, trage den Tag unten mit anderen Zeiten ein.
      </p>
      {note && <p className="hint">{note} Trage solche Tage unten als Ausnahme ein.</p>}
    </>
  );
}
