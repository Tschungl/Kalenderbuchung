"use client";

import { createContext, useContext, useEffect, useId, useState } from "react";
import { useT } from "@/components/TeamLanguage";
import type { TimesQuery } from "@/components/booking/useStartTimes";
import { Select } from "@/components/ui/Select";
import { dateFormat } from "@/lib/format";
import type { CheckedDate } from "@/lib/series";
import { MAX_SERIES, seriesDates } from "@/lib/seriesDates";
import { both } from "@/lib/texts/team";
import type { Locale } from "@/lib/texts/voice";

/** Was der Knopf unter dem Formular über die Serie wissen muss */
export type Series = { /** So viele Termine werden eingetragen */ count: number; /** Die Kalender werden noch geprüft */ checking: boolean };
export const SINGLE: Series = { count: 1, checking: false };
export const SeriesContext = createContext<(series: Series) => void>(() => {});

const RHYTHMS = [both("Nicht wiederholen", "Don’t repeat"), both("Jede Woche", "Every week"), both("Alle 2 Wochen", "Every 2 weeks"), both("Alle 3 Wochen", "Every 3 weeks"), both("Alle 4 Wochen", "Every 4 weeks")];

type Props = {
  query: TimesQuery;
  /** Der erste Termin. null = noch nicht gewählt */
  start: number | null;
  /** Länge in Minuten */
  duration: number;
  /** Weiter im Voraus geht nichts, in ms seit 1970 */
  until: number;
  timeZone: string;
  /** Es ist noch offen, wer aus dem Team die Termine übernimmt */
  hostOpen: boolean;
};

/**
 * Derselbe Termin noch einmal in den nächsten Wochen, zum Beispiel zehnmal dienstags um 10 Uhr. Was belegt ist, fällt weg,
 * Feiertage und Urlaub sind abgewählt. Im Formular steht danach für jeden Termin ein `start`.
 */
export function RepeatField({ query, start, duration, until, timeZone, hostOpen }: Props) {
  const t = useT();
  const id = useId();
  const [weeks, setWeeks] = useState(0);
  const [count, setCount] = useState(10);
  /** Was jemand selbst an- oder abgewählt hat */
  const [changed, setChanged] = useState<ReadonlyMap<number, boolean>>(new Map());
  const repeats = start !== null && weeks > 0;
  const dates = repeats ? seriesDates(start, weeks, count, timeZone).filter((date) => date <= until) : [];
  const { resultOf, checking, failed, retry } = useChecked(query, duration, dates);
  const rows = dates.map((date) => {
    const { free = true, note } = resultOf(date) ?? {};
    return { date, free, note, on: free && (changed.get(date) ?? !note) };
  });
  const chosen = rows.filter((r) => r.on);

  const report = useContext(SeriesContext);
  const total = repeats ? chosen.length : 1;
  useEffect(() => {
    report({ count: total, checking });
    return () => report(SINGLE);
  }, [report, total, checking]);

  if (start === null) return <input type="hidden" name="start" value="" />;
  const left = rows.length - chosen.length;
  const more = Math.min(MAX_SERIES, count + left);
  return (
    <div className="space-y-4">
      {!repeats && <input type="hidden" name="start" value={new Date(start).toISOString()} />}
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor={`${id}-weeks`}>{t("Wiederholen", "Repeat")}</label>
          <Select id={`${id}-weeks`} value={weeks} disabled={hostOpen} onChange={(e) => setWeeks(Number(e.target.value))} aria-describedby={hostOpen ? `${id}-hint` : undefined}>
            {RHYTHMS.map((text, i) => <option key={t(text)} value={i}>{t(text)}</option>)}
          </Select>
          {hostOpen && <p className="hint" id={`${id}-hint`}>{t("Für eine Serie wähle oben zuerst aus, bei wem sie stattfindet.", "For a series, first choose above who it is with.")}</p>}
        </div>
        {repeats && (
          <div className="step-in">
            <label className="label" htmlFor={`${id}-count`}>{t("Anzahl", "Number")}</label>
            <Select id={`${id}-count`} value={count} onChange={(e) => setCount(Number(e.target.value))}>
              {Array.from({ length: MAX_SERIES - 1 }, (_, i) => <option key={i} value={i + 2}>{i + 2}{t(" Termine", " appointments")}</option>)}
            </Select>
          </div>
        )}
      </div>
      {repeats && (
        <fieldset className="step-in rounded-xl border border-line px-4 pb-3">
          <legend className="px-1 text-sm font-semibold">{t("Termine der Serie", "Appointments in the series")}</legend>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 pt-1 text-sm text-soft">
            <p role="status">
              {checking ? t("Einen Moment, die Kalender werden geprüft …", "One moment, checking the calendars …")
                : failed ? t("Ob alle Zeiten frei sind, ließ sich gerade nicht prüfen. Beim Eintragen wird noch einmal nachgesehen.", "It was not possible to check whether all times are free. They will be checked again when you add them.")
                : !chosen.length ? t("Keiner dieser Tage ist frei. Wähle eine andere Zeit.", "None of these days is free. Choose another time.")
                : t(`${chosen.length === 1 ? "Ein Termin" : `${chosen.length} Termine`}, der letzte am ${formatLong(chosen.at(-1)!.date, timeZone, t.locale)}.${left ? ` ${left === 1 ? "Ein Tag fällt" : `${left} Tage fallen`} aus.` : ""}`, `${chosen.length === 1 ? "One appointment" : `${chosen.length} appointments`}, the last on ${formatLong(chosen.at(-1)!.date, timeZone, t.locale)}.${left ? ` ${left === 1 ? "One day is" : `${left} days are`} left out.` : ""}`)}
            </p>
            {failed && <button type="button" className="link" onClick={retry}>{t("Noch einmal prüfen", "Check again")}</button>}
            {!checking && !failed && chosen.length > 0 && left > 0 && more > count && (
              <button type="button" className="link" onClick={() => setCount(more)}>{more - count === 1 ? t("Dafür einen anhängen", "Add one more instead") : t(`Dafür ${more - count} anhängen`, `Add ${more - count} more instead`)}</button>
            )}
          </div>
          <ul className="mt-2 gap-x-8 sm:columns-2">
            {rows.map(({ date, free, note, on }) => (
              <li key={date} className="break-inside-avoid">
                <label className={`flex min-h-10 items-center gap-3 py-1 ${free ? "cursor-pointer" : "text-muted"}`}>
                  <input
                    type="checkbox"
                    name="start"
                    value={new Date(date).toISOString()}
                    checked={on}
                    disabled={!free}
                    onChange={(e) => setChanged(new Map(changed).set(date, e.target.checked))}
                  />
                  <span className={`tabular-nums ${free ? "" : "line-through"}`}>{formatShort(date, timeZone, t.locale)}</span>
                  {(!free || note) && <span className={`badge ml-auto min-w-0 truncate ${free ? "bg-warn-wash text-warn" : "bg-line/70 text-soft"}`}>{free ? t(note) : t("belegt", "taken")}</span>}
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      )}
    </div>
  );
}

const formatShort = (date: number, timeZone: string, locale: Locale) => dateFormat(locale, { timeZone, weekday: "short", day: "numeric", month: "long", year: "numeric" }).format(date);
const formatLong = (date: number, timeZone: string, locale: Locale) => dateFormat(locale, { timeZone, weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(date);

/** Fragt den Server, ob diese Zeiten frei sind. Was schon bekannt ist, wird nicht noch einmal gefragt. */
function useChecked({ org, event, team = "" }: TimesQuery, duration: number, dates: number[]) {
  const [known, setKnown] = useState<ReadonlyMap<string, CheckedDate>>(new Map());
  const [failedFor, setFailedFor] = useState("");
  const keyOf = (date: number) => `${duration} ${date}`;
  const missing = dates.filter((date) => !known.has(keyOf(date))).join();
  const failed = missing !== "" && failedFor === missing;

  useEffect(() => {
    if (!missing || failed) return;
    const controller = new AbortController();
    const load = async () => {
      const wanted = missing.split(",").map(Number);
      const params = new URLSearchParams([["org", org], ["event", event], ["team", team], ["duration", String(duration)], ...wanted.map((date) => ["at", new Date(date).toISOString()])]);
      try {
        const res = await fetch(`/api/slots/at?${params}`, { signal: controller.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const { dates: found } = (await res.json()) as { dates: CheckedDate[] };
        setKnown((before) => new Map([...before, ...wanted.map((date, i) => [`${duration} ${date}`, found[i]] as const)]));
      } catch {
        if (!controller.signal.aborted) setFailedFor(missing);
      }
    };
    // Wer die Anzahl mit der Tastatur ändert, kommt an vielen vorbei
    const timer = setTimeout(load, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [missing, failed, org, event, team, duration]);

  return { resultOf: (date: number) => known.get(keyOf(date)), checking: missing !== "" && !failed, failed, retry: () => setFailedFor("") };
}
