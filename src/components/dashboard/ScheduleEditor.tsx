"use client";

import { useState } from "react";
import { useT } from "@/components/TeamLanguage";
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
import type { T } from "@/lib/texts/team";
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
  const t = useT();
  const [weekly, setWeekly] = useState(savedWeekly);
  const [exceptions, setExceptions] = useState(savedExceptions);
  const [timeZone, setTimeZone] = useState(savedZone);
  const [holidays, setHolidays] = useState(savedHolidays ?? "");
  const zones = useZoneOptions(timeZone, t.locale);
  const updateException = (i: number, change: Partial<Exception>) =>
    setExceptions((all) => all.map((e, j) => (j === i ? { ...e, ...change } : e)));

  return (
    <ActionForm action={action} hideMessage className="space-y-6">
      <input type="hidden" name="weekly" value={JSON.stringify(weekly)} />
      <input type="hidden" name="exceptions" value={JSON.stringify(exceptions)} />
      <input type="hidden" name="version" value={version ?? ""} />

      <section className="card space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="section-title">{t("Wochenzeiten", "Weekly hours")}</h2>
          <label className="flex items-center gap-2 text-sm text-soft">
            {t("Zeitzone", "Time zone")}
            <Select className="w-48" name="timeZone" value={timeZone} onPointerDown={zones.open} onFocus={zones.open} onChange={(e) => setTimeZone(e.target.value)}>
              {zones.options}
            </Select>
          </label>
        </div>
        <WeekEditor weekly={weekly} onChange={setWeekly} closed={t("nicht verfügbar", "not available")} />
        <div className="border-t border-line pt-5">
          <label className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
            <span className="font-semibold">{t("Höchstens", "At most")}</span>
            <input className="input w-20" type="number" name="maxPerDay" min={1} max={100} defaultValue={maxPerDay ?? ""} />
            <span className="font-semibold">{t("Termine pro Tag", "appointments per day")}</span>
          </label>
          <p className="hint">{t("Zählt über alle Meeting-Typen hinweg. Leer lassen für beliebig viele.", "Counts across all meeting types. Leave empty for no limit.")}</p>
        </div>
      </section>

      <section className="card space-y-4">
        <div>
          <h2 className="section-title">{t("Feiertage, Urlaub und Ausnahmen", "Public holidays, time off and exceptions")}</h2>
          <p className="mt-1 text-sm text-soft">{t("Gilt an diesen Tagen statt der Wochenzeiten.", "Applies on these days instead of the weekly hours.")}</p>
        </div>
        <div>
          <label className="label" htmlFor="holidays">{t("Gesetzliche Feiertage", "Public holidays")}</label>
          <Select className="max-w-96" id="holidays" name="holidays" value={holidays} onChange={(e) => setHolidays(e.target.value)}>
            <option value="">{t("Nicht berücksichtigen", "Don’t take into account")}</option>
            <RegionGroup label={t("Deutschland", "Germany")} codes={REGIONS.filter((code) => code.startsWith("DE"))} />
            <RegionGroup label={t("Weitere Länder", "Other countries")} codes={REGIONS.filter((code) => !code.startsWith("DE"))} />
          </Select>
          {holidays && <NextHolidays region={holidays} today={today} />}
        </div>
        {exceptions.map((e, i) => (
          <div key={i} className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl bg-raised p-3">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <input
                type="date"
                aria-label={t("Erster Tag", "First day")}
                className="input w-auto"
                min={today}
                required
                value={e.from}
                onChange={(ev) => updateException(i, { from: ev.target.value, to: ev.target.value > e.to ? ev.target.value : e.to })}
              />
              <span className="flex items-center gap-2">
                {t("bis", "to")}
                <input type="date" aria-label={t("Letzter Tag", "Last day")} className="input w-auto" min={e.from} required value={e.to} onChange={(ev) => updateException(i, { to: ev.target.value })} />
              </span>
            </div>
            <Select
              className="w-44"
              aria-label={t("Art der Ausnahme", "Type of exception")}
              value={e.intervals.length ? "zeiten" : "frei"}
              onChange={(ev) => updateException(i, { intervals: ev.target.value === "zeiten" ? [DEFAULT_RANGE] : [] })}
            >
              <option value="frei">{t("Nicht verfügbar", "Not available")}</option>
              <option value="zeiten">{t("Andere Zeiten", "Different times")}</option>
            </Select>
            {e.intervals.length > 0 && <Ranges label={t("Ausnahme", "Exception")} ranges={e.intervals} onChange={(intervals) => updateException(i, { intervals })} />}
            <button type="button" className="btn-icon ml-auto" aria-label={t("Ausnahme entfernen", "Remove exception")} onClick={() => setExceptions((all) => all.filter((_, j) => j !== i))}>
              <Icon name="close" className="h-4 w-4" />
            </button>
            {e.intervals.length === 0 && <Remaining {...appointments.find((a) => a.from === e.from && a.to === e.to)} />}
          </div>
        ))}
        <button type="button" className="btn-secondary" onClick={() => setExceptions((all) => [...all, { from: today, to: today, intervals: [] }])}>
          <Icon name="plus" className="h-4 w-4" />
          {t("Ausnahme hinzufügen", "Add exception")}
        </button>
      </section>

      <SaveBar>
        <SubmitButton busy={t("Wird gespeichert…", "Saving…")}>{t("Verfügbarkeit speichern", "Save availability")}</SubmitButton>
      </SaveBar>
    </ActionForm>
  );
}

function Remaining({ open, href }: { open?: number; href?: string }) {
  const t = useT();
  if (!href) return null;
  return (
    <p className="flex basis-full flex-wrap gap-x-2 text-sm">
      <span>{open === 1 ? t("Du hast in dieser Zeit noch einen Termin.", "You still have one appointment during this time.") : t(`Du hast in dieser Zeit noch ${open} Termine.`, `You still have ${open} appointments during this time.`)}</span>
      <WarmLink href={href} className="link">{t("Übergeben oder absagen", "Hand over or cancel")}</WarmLink>
    </p>
  );
}

const REGIONS = Object.keys(HOLIDAY_REGIONS);

function RegionGroup({ label, codes }: { label: string; codes: string[] }) {
  const t = useT();
  return <optgroup label={label}>{codes.map((code) => <option key={code} value={code}>{t(HOLIDAY_REGIONS[code])}</option>)}</optgroup>;
}

const dayText = (day: string, t: T) => dateFormat(t.locale, { weekday: "short", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));

function NextHolidays({ region, today }: { region: string; today: string }) {
  const t = useT();
  const days = nextHolidays(region, today, 3).map((h) => `${dayText(h.date, t)} (${t(h.name)})`);
  const note = holidayNote(region);
  return (
    <>
      <p className="hint">
        {t("An diesen Tagen kann dich niemand buchen, als nächstes am ", "No one can book you on these days, the next one being ")}{days.join(", ")}{t(". Arbeitest du doch, trage den Tag unten mit anderen Zeiten ein.", ". If you do work, add the day below with different times.")}
      </p>
      {note && <p className="hint">{t(note)} {t("Trage solche Tage unten als Ausnahme ein.", "Add such days below as an exception.")}</p>}
    </>
  );
}
