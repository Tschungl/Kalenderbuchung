import { useState } from "react";
import { useT } from "@/components/TeamLanguage";
import { WeekEditor } from "@/components/dashboard/WeekEditor";
import { Switch } from "@/components/ui/Switch";
import type { OwnHours } from "@/lib/bookable";
import { addDays } from "@/lib/calendarGrid";

function Choice({ label, hint, ...input }: { label: string; hint: string } & Omit<React.ComponentProps<"input">, "type" | "className">) {
  return (
    <label className="choice">
      <input {...input} type="radio" className="mt-0.5" />
      <span>
        <span className="block font-semibold">{label}</span>
        <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted">{hint}</span>
      </span>
    </label>
  );
}

/** An welchen Tagen und zu welchen Uhrzeiten gebucht werden kann. Ausgeschaltete eigene Zeiten bleiben im Formular, damit sie nicht verloren gehen. */
export function HoursFields({ hours: saved, mixedZones }: { hours: OwnHours; /** Im Team gibt es mehrere Zeitzonen */ mixedZones: boolean }) {
  const t = useT();
  const [hours, setHours] = useState(saved);
  const set = (change: Partial<OwnHours>) => setHours((h) => ({ ...h, ...change }));
  return (
    <>
      <input type="hidden" name="hours" value={JSON.stringify(hours)} />
      <fieldset>
        <legend className="label">{t("Tage und Uhrzeiten", "Days and times")}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          <Choice name="hoursMode" value="hosts" label={t("Wie die Gastgeber arbeiten", "When the hosts work")} hint={t("Ihre Zeiten stehen bei jedem unter „Verfügbarkeit“.", "Each person’s hours are set under “Availability”.")} checked={!hours.enabled} onChange={() => set({ enabled: false })} />
          <Choice name="hoursMode" value="own" label={t("Nur zu bestimmten Zeiten", "Only at certain times")} hint={t("Zum Beispiel nur dienstags von 14 bis 16 Uhr.", "For example, only on Tuesdays from 14:00 to 16:00.")} checked={hours.enabled} onChange={() => set({ enabled: true })} />
        </div>
      </fieldset>
      {hours.enabled && (
        <div className="space-y-3">
          <WeekEditor weekly={hours.weekly} onChange={(weekly) => set({ weekly })} closed={t("nicht buchbar", "not bookable")} />
          {mixedZones && <p className="hint">{t("Die Uhrzeiten gelten in der Zeitzone des Gastgebers, bei mehreren in der des ersten.", "The times apply in the host’s time zone, or in the first host’s if there are several.")}</p>}
          <Switch
            label={t("Auch außerhalb der Arbeitszeiten", "Also outside working hours")}
            hint={t("Dann reicht es, wenn die Gastgeber nichts anderes im Kalender haben. Urlaub, Feiertage und Ausnahmen gelten weiter.", "Then it is enough for the hosts to have nothing else in their calendar. Holidays, public holidays and exceptions still apply.")}
            checked={hours.beyond}
            onChange={(e) => set({ beyond: e.target.checked })}
          />
        </div>
      )}
    </>
  );
}

/** Wie weit im Voraus gebucht werden kann: laufend oder nur in einem festen Zeitraum */
export function PeriodFields({ maxDaysAhead, bookableFrom, bookableUntil }: { maxDaysAhead: number; bookableFrom: string | null; bookableUntil: string | null }) {
  const t = useT();
  const [fixed, setFixed] = useState(!!bookableUntil);
  const [from, setFrom] = useState(bookableFrom ?? "");
  const [until, setUntil] = useState(bookableUntil ?? "");
  const chooseFixed = () => {
    setFixed(true);
    if (from) return;
    const today = new Date().toISOString().slice(0, 10);
    setFrom(today);
    setUntil(addDays(today, 27));
  };
  return (
    <div className="space-y-3">
      <fieldset>
        <legend className="label">{t("Zeitraum", "Period")}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          <Choice name="period" value="rolling" label={t("Laufend", "Ongoing")} hint={t("Ab heute, so weit im Voraus wie unten angegeben.", "From today, as far in advance as set below.")} checked={!fixed} onChange={() => setFixed(false)} />
          <Choice name="period" value="fixed" label={t("Fester Zeitraum", "Fixed period")} hint={t("Zum Beispiel für eine Messe oder eine Aktion.", "For example, for a trade fair or a promotion.")} checked={fixed} onChange={chooseFixed} />
        </div>
      </fieldset>
      <div hidden={fixed} className="flex flex-wrap items-center gap-2 text-sm text-soft [&[hidden]]:hidden">
        <label htmlFor="maxDaysAhead">{t("Buchbar bis", "Can be booked up to")}</label>
        <input className="input w-20" type="number" id="maxDaysAhead" name="maxDaysAhead" min={1} max={365} required={!fixed} defaultValue={maxDaysAhead} />
        {t("Tage im Voraus", "days in advance")}
      </div>
      {fixed && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-soft">
          <label className="flex items-center gap-2">
            {t("Vom", "From")}
            <input
              className="input w-auto"
              type="date"
              name="bookableFrom"
              aria-label={t("Erster buchbarer Tag", "First bookable day")}
              required
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                if (until && e.target.value > until) setUntil(e.target.value);
              }}
            />
          </label>
          <label className="flex items-center gap-2">
            {t("bis zum", "to")}
            <input className="input w-auto" type="date" name="bookableUntil" aria-label={t("Letzter buchbarer Tag", "Last bookable day")} min={from} required value={until} onChange={(e) => setUntil(e.target.value)} />
          </label>
        </div>
      )}
    </div>
  );
}
