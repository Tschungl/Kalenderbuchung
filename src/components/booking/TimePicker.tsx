"use client";

import { use, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { addMonths, endOfDay, formatDay, groupByDay, monthAfter, monthOf, monthView } from "@/lib/calendarGrid";
import type { StartTimes } from "@/lib/slots";
import type { HostOption } from "@/lib/wish";
import { dayInZone } from "@/lib/zone";
import { MonthCalendar } from "./MonthCalendar";
import { TimeList } from "./TimeList";
import { TimeZoneSelect } from "./TimeZoneSelect";
import { useStartTimes, type Fit, type TimesQuery } from "./useStartTimes";
import { useTexts } from "./VoiceProvider";

const DAY_MS = 86_400_000;
const noSubscription = () => () => {};
let zoneCache: string | undefined;
const browserZone = () => (zoneCache ??= Intl.DateTimeFormat().resolvedOptions().timeZone);

/** Was der Server beim Rendern annimmt, bis der Browser seine eigene Zeitzone einsetzt */
export type RenderedWith = { now: number; timeZone: string };
/** Fester Zeitraum, in dem gebucht werden kann. `until` gehört nicht mehr dazu, `lastDay` ist der letzte Tag. */
export type BookablePeriod = { from: number; until: number; lastDay: string };

/**
 * Kalender und Uhrzeiten. Der Server zeichnet beides schon mit, damit die freien Zeiten mit der
 * Seite erscheinen und nicht erst, wenn alle Skripte geladen sind.
 */
export function TimePicker({
  query,
  durations,
  duration,
  host,
  period,
  maxDaysAhead,
  initial,
  rendered,
  zone,
  openAt,
  reloadSignal,
  onPick,
}: {
  query: TimesQuery;
  /** Alle Längen, die zur Wahl stehen, aufsteigend */
  durations: number[];
  duration: number;
  /** Nur Zeiten dieser Person */
  host?: HostOption;
  /** Fester Zeitraum. Ohne ihn geht es laufend `maxDaysAhead` Tage im Voraus. */
  period: BookablePeriod | null;
  maxDaysAhead: number;
  initial: Promise<StartTimes | null>;
  rendered: RenderedWith;
  /** Feste Zeitzone. Ohne sie gilt die des Browsers, und es steht eine Auswahl darunter. */
  zone?: string;
  /** Mit diesem Tag öffnet sich der Kalender statt mit dem ersten freien */
  openAt?: string;
  reloadSignal: number;
  /** `seats`: freie Plätze zu dieser Zeit, wenn Kunden sie sehen dürfen */
  onPick: (start: number, timeZone: string, seats?: number) => void;
}) {
  const tx = useTexts();
  const ownZone = useSyncExternalStore(noSubscription, browserZone, () => rendered.timeZone);
  const [chosenZone, setChosenZone] = useState<string | null>(null);
  const [month, setMonth] = useState(openAt ? monthOf(openAt) : null);
  const [day, setDay] = useState(openAt ?? null);
  const timesRef = useRef<HTMLDivElement>(null);

  const timeZone = zone ?? chosenZone ?? ownZone;
  const firstMonth = (now: number) => monthOf(dayInZone(Math.max(now, period?.from ?? 0), timeZone));
  /** Bis hierhin muss alles geladen sein, um einen Monat zu zeigen */
  const endOfView = (shown: string, now: number) => Math.min(endOfDay(monthView(shown, dayInZone(now, timeZone)).at(-1)!), lastBookable(now));
  const lastBookable = (now: number) => (period ? period.until - 1 : now + maxDaysAhead * DAY_MS);
  const { times, coveredTo, loadedAt, failed, reload } = useStartTimes({
    query,
    first: use(initial),
    now: rendered.now,
    firstBookable: period?.from,
    // Den Folgemonat gleich mitladen, damit Blättern ohne Warten geht
    neededUntil: (now) => endOfView(monthAfter(month ?? firstMonth(now), dayInZone(now, timeZone)), now),
    reloadSignal,
  });

  const today = dayInZone(loadedAt, timeZone);
  const startMonth = firstMonth(loadedAt);
  const lastMonth = monthOf(dayInZone(lastBookable(loadedAt), timeZone));
  // Alle Längen kommen auf einmal, damit die Auswahl ohne Warten wirkt
  const longer = durations.indexOf(duration);
  const hostId = host?.id;
  const byDay = useMemo(() => {
    const fits = (fit: Fit) => (hostId && fit.at ? fit.at(hostId) > longer : fit.longer >= longer);
    return groupByDay([...times].flatMap(([start, fit]) => (fits(fit) ? [start] : [])), timeZone);
  }, [times, longer, hostId, timeZone]);
  const seatsAt = (start: number) => times.get(start / 60_000)?.seats;
  const days = [...byDay.keys()];
  // Ohne eigene Auswahl zeigt der Kalender den ersten Monat mit freien Zeiten
  const shownMonth = month ?? (days.length ? monthOf(days[0]) : startMonth);
  const view = monthView(shownMonth, today);
  const following = monthAfter(shownMonth, today);
  const monthLoaded = coveredTo >= endOfView(shownMonth, loadedAt);
  const shownDay = day && byDay.has(day) && view.includes(day) ? day : days.find((d) => view.includes(d));
  const nextFree = days.find((d) => d > view.at(-1)!);

  function turnTo(other: string) {
    setMonth(other);
    setDay(null);
  }

  function pickDay(d: string) {
    setDay(d);
    if (window.matchMedia("(max-width: 639px)").matches) {
      requestAnimationFrame(() => timesRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
    }
  }

  return (
    <PickerGrid
      calendar={
        <>
          <MonthCalendar
            month={shownMonth}
            days={view}
            today={today}
            freeDays={byDay}
            selectedDay={shownDay}
            loading={!monthLoaded && !failed}
            onBack={shownMonth > startMonth ? () => turnTo(addMonths(shownMonth, -1)) : undefined}
            onForward={following <= lastMonth ? () => turnTo(following) : undefined}
            onDay={pickDay}
          />
          {!zone && <TimeZoneSelect value={timeZone} now={loadedAt} onChange={setChosenZone} />}
        </>
      }
      times={
        <div ref={timesRef} className="scroll-mb-6">
          {failed ? (
            <div className="space-y-3 text-sm">
              <p className="text-bad" role="alert">{tx.timesFailed}</p>
              <button type="button" className="btn-secondary" onClick={reload}>{tx.tryAgain}</button>
            </div>
          ) : shownDay ? (
            // Beim Anklicken zählt die Zeitzone des Browsers, auch wenn noch die Anzeige des Servers steht
            <TimeList day={shownDay} times={byDay.get(shownDay)!} seatsAt={seatsAt} timeZone={timeZone} onPick={(start) => onPick(start, zone ?? chosenZone ?? browserZone(), seatsAt(start))} />
          ) : monthLoaded ? (
            <div className="space-y-3 text-sm text-soft">
              <p>{period && period.until <= loadedAt ? tx.lastDayWas(formatDay(period.lastDay, tx.locale)) : host ? tx.monthFullWith(host.name, duration) : durations.length > 1 ? tx.monthFullFor(duration) : tx.monthFull}</p>
              {nextFree && (
                <button
                  type="button"
                  className="btn-secondary h-auto whitespace-normal"
                  onClick={() => {
                    setMonth(monthOf(nextFree));
                    setDay(nextFree);
                  }}
                >
                  {tx.nextFree(formatDay(nextFree, tx.locale))}
                </button>
              )}
            </div>
          ) : (
            <TimesSkeleton />
          )}
        </div>
      }
    />
  );
}

/** Platzhalter, bis der Kalender geantwortet hat */
export function PickerSkeleton() {
  return (
    <PickerGrid
      calendar={
        <div aria-hidden="true">
          <div className="mb-3 flex h-11 items-center">
            <div className="skeleton h-5 w-32" />
          </div>
          <div className="grid grid-cols-7 gap-1 pt-5">
            {Array.from({ length: 35 }, (_, i) => (
              <span key={i} className="skeleton h-[2.875rem]" />
            ))}
          </div>
        </div>
      }
      times={<TimesSkeleton />}
    />
  );
}

const PickerGrid = ({ calendar, times }: { calendar: React.ReactNode; times: React.ReactNode }) => (
  <div className="mt-5 grid gap-8 sm:grid-cols-[minmax(0,1fr)_11rem]">
    <div>{calendar}</div>
    {times}
  </div>
);

const TimesSkeleton = () => (
  <div className="space-y-2" role="status" aria-label={useTexts().timesLoading}>
    <div className="skeleton mb-4 h-5 w-32" />
    {Array.from({ length: 6 }, (_, i) => (
      <div key={i} className="skeleton h-11" />
    ))}
  </div>
);
