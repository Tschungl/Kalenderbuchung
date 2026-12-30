"use client";

import { Activity, Suspense, useId, useState } from "react";
import { DurationPicker } from "@/components/booking/DurationPicker";
import { PickerSkeleton, TimePicker, type RenderedWith } from "@/components/booking/TimePicker";
import type { TimesQuery } from "@/components/booking/useStartTimes";
import { VoiceProvider } from "@/components/booking/VoiceProvider";
import { Icon } from "@/components/ui/Icon";
import { addDays, formatDay, isDay } from "@/lib/calendarGrid";
import type { StartTimes } from "@/lib/slots";
import { dayInZone, formatTime, instantInZone } from "@/lib/zone";
import { RepeatField } from "./RepeatField";

/** Wie weit im Voraus das Team einträgt, siehe MAX_PERIOD_DAYS */
const MAX_DAYS_AHEAD = 730;

/**
 * Zeit eines Termins, den das Team einträgt oder verschiebt: eine der freien Zeiten oder eine eigene Uhrzeit.
 * Im Formular steht sie danach als `start`, die gewählte Länge als `duration`. Eine Serie hat mehrere `start`.
 */
export function WhenField({
  query,
  durations,
  durationMin,
  initial,
  picked,
  rendered,
  repeat,
}: {
  query: TimesQuery;
  durations: number[];
  durationMin: number;
  initial: Promise<StartTimes | null>;
  /** Mit dieser Zeit beginnt die Auswahl */
  picked?: number;
  /** In der Zeitzone der angemeldeten Person, wie überall im Dashboard */
  rendered: RenderedWith;
  /** Es darf eine Serie werden. „hostOpen“: Dafür muss erst feststehen, bei wem. Fehlt beim Verschieben. */
  repeat?: "possible" | "hostOpen";
}) {
  const [duration, setDuration] = useState(durationMin);
  const [start, setStart] = useState(picked ?? null);
  const { timeZone } = rendered;
  const choice = durations.length > 1;
  return (
    <VoiceProvider voice="DU">
      <div className="flex flex-col gap-5">
        {!repeat && <input type="hidden" name="start" value={start ? new Date(start).toISOString() : ""} />}
        {choice ? <div className="-mt-4"><DurationPicker durations={durations} value={duration} onChange={setDuration} /></div> : <input type="hidden" name="duration" value={duration} />}
        {start !== null && (
          <div className="step-in flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-xl bg-accent-wash px-4 py-3" aria-live="polite">
            <p>
              <span className="block text-sm font-medium text-soft">{formatDay(dayInZone(start, timeZone))} {dayInZone(start, timeZone).slice(0, 4)}</span>
              <span className="text-2xl font-bold tabular-nums tracking-tight">{formatTime(start, timeZone)}</span>
              <span className="font-semibold"> bis {formatTime(start + duration * 60_000, timeZone)} Uhr</span>
            </p>
            <button type="button" className="btn-secondary btn-sm" onClick={() => setStart(null)}>Andere Zeit wählen</button>
          </div>
        )}
        {repeat && <RepeatField query={query} start={start} duration={duration} until={rendered.now + MAX_DAYS_AHEAD * 86_400_000} timeZone={timeZone} hostOpen={repeat === "hostOpen"} />}
        {/* Bleibt erhalten, damit beim Zurückgehen Monat und Tag noch stimmen */}
        <Activity mode={start === null ? "visible" : "hidden"}>
          <div className={choice ? "-mt-2" : "-mt-5"}>
            <Suspense fallback={<PickerSkeleton />}>
              <TimePicker
                query={query}
                durations={durations}
                duration={duration}
                period={null}
                maxDaysAhead={MAX_DAYS_AHEAD}
                initial={initial}
                rendered={rendered}
                zone={timeZone}
                openAt={picked ? dayInZone(picked, timeZone) : undefined}
                reloadSignal={0}
                onPick={setStart}
              />
            </Suspense>
          </div>
          <OwnTime now={rendered.now} timeZone={timeZone} onPick={setStart} />
        </Activity>
      </div>
    </VoiceProvider>
  );
}

/** Eine Uhrzeit, die nicht unter den freien steht, z.B. am Abend oder in der Mittagspause */
function OwnTime({ now, timeZone, onPick }: { now: number; timeZone: string; onPick: (start: number) => void }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState("");
  const [time, setTime] = useState("");
  const [missing, setMissing] = useState(false);
  const today = dayInZone(now, timeZone);

  function apply() {
    const complete = isDay(day) && /^\d{2}:\d{2}$/.test(time);
    setMissing(!complete);
    if (complete) onPick(instantInZone(day, time, timeZone));
  }

  if (!open) {
    return (
      <button type="button" className="link inline-flex items-center gap-1 self-start text-sm" onClick={() => setOpen(true)}>
        <Icon name="clock" className="h-4 w-4" />
        Andere Uhrzeit eintragen
      </button>
    );
  }
  return (
    <fieldset
      className="step-in rounded-xl border border-line p-4"
      onKeyDown={(e) => {
        if (e.key !== "Enter" || !(e.target instanceof HTMLInputElement)) return;
        // Sonst würde schon das ganze Formular abgeschickt
        e.preventDefault();
        apply();
      }}
    >
      <legend className="px-1 text-sm font-semibold">Andere Uhrzeit</legend>
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className="label" htmlFor={`${id}-day`}>Tag</label>
          <input className="input w-44" id={`${id}-day`} type="date" min={today} max={addDays(today, MAX_DAYS_AHEAD)} value={day} onChange={(e) => setDay(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor={`${id}-time`}>Beginn</label>
          <input className="input w-32" id={`${id}-time`} type="time" step={300} value={time} onChange={(e) => setTime(e.target.value)} />
        </div>
        <button type="button" className="btn-secondary" onClick={apply}>Übernehmen</button>
      </div>
      {missing && <p className="mt-2 text-sm font-medium text-bad" role="alert">Gib Tag und Uhrzeit an.</p>}
      <p className="hint">Das geht auch außerhalb der üblichen Zeiten. Steht im Kalender schon etwas, erfährst du es beim Eintragen.</p>
    </fieldset>
  );
}
