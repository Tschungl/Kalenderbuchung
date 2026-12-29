"use client";

import dynamic from "next/dynamic";
import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { OrgMark } from "@/components/BrandedPage";
import { Icon, type IconName } from "@/components/ui/Icon";
import { addMonths, dayInZone, endOfMonth, formatDay, formatTime, groupByDay, monthOf } from "@/lib/calendarGrid";
import { t, type Anrede } from "@/lib/salutation";
import type { StartTimes } from "@/lib/slots";
import { BookingForm, type BookingResult } from "./BookingForm";
import { Confirmation } from "./Confirmation";
import { MonthCalendar } from "./MonthCalendar";
import { RescheduleConfirm } from "./RescheduleConfirm";
import { TimeList } from "./TimeList";
import { TimeZoneSelect } from "./TimeZoneSelect";
import { useStartTimes } from "./useStartTimes";

// Der Chat wird erst geladen, wenn ihn jemand öffnet
const NegotiationChat = dynamic(() => import("@/components/NegotiationChat").then((m) => m.NegotiationChat), {
  loading: () => <div className="skeleton h-64" />,
});

export type BookingCardProps = {
  org: { slug: string; name: string; logoUrl: string | null; href?: string };
  event: {
    slug: string;
    title: string;
    description: string | null;
    durationMin: number;
    maxGuests: number;
    maxDaysAhead: number;
    location: string;
    hostNames: string[];
  };
  /** Freie Zeiten, die der Server schon beim Rendern abfragt */
  initial: Promise<StartTimes | null>;
  confirmationText?: string | null;
  embed?: boolean;
  negotiationEnabled?: boolean;
  /** KI-Vorabfragen: Buchung läuft über den Assistenten */
  intake?: { intro: string };
  /** Anrede der Kunden (Organisationseinstellung) */
  anrede?: Anrede;
  /** Bestehende Buchung: dann wird verschoben statt neu gebucht */
  reschedule?: { token: string; currentLabel: string };
};

const DAY_MS = 86_400_000;

// Zeitzone und heutiges Datum kennt nur der Browser, bis dahin steht ein Platzhalter
type Browser = { timeZone: string; now: number };
let browserCache: Browser | null = null;
const readBrowser = () => (browserCache ??= { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, now: Date.now() });
const noSubscription = () => () => {};

export function BookingCard({ org, event, initial, confirmationText, embed, negotiationEnabled, intake, anrede, reschedule }: BookingCardProps) {
  const tx = t(anrede);
  const browser = useSyncExternalStore(noSubscription, readBrowser, () => null);
  const [chosenZone, setChosenZone] = useState<string | null>(null);
  const [month, setMonth] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [negotiating, setNegotiating] = useState(false);
  const [done, setDone] = useState<BookingResult | null>(null);
  const timesRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLDivElement>(null);

  const timeZone = chosenZone ?? browser?.timeZone ?? "Europe/Berlin";
  const today = browser ? dayInZone(browser.now, timeZone) : null;
  const lastBookable = browser ? browser.now + event.maxDaysAhead * DAY_MS : 0;
  const thisMonth = today && monthOf(today);
  const lastMonth = browser && monthOf(dayInZone(lastBookable, timeZone));

  const viewed = month ?? thisMonth;
  // Den Folgemonat gleich mitladen, damit Blättern ohne Warten geht
  const neededUntil = viewed ? Math.min(endOfMonth(addMonths(viewed, 1)), lastBookable) : 0;
  const { starts, coveredTo, error, reload } = useStartTimes({ org: org.slug, event: event.slug, initial, neededUntil, move: reschedule?.token });

  const byDay = useMemo(() => groupByDay(starts, timeZone), [starts, timeZone]);
  const firstFree = byDay.keys().next().value ?? null;
  // Ohne eigene Auswahl zeigt der Kalender den ersten Monat mit freien Zeiten
  const shownMonth = month ?? (firstFree ? monthOf(firstFree) : thisMonth);
  const monthLoaded = !!shownMonth && coveredTo >= Math.min(endOfMonth(shownMonth), lastBookable);
  const firstInMonth = shownMonth ? [...byDay.keys()].find((d) => monthOf(d) === shownMonth) ?? null : null;
  const shownDay = day && byDay.has(day) && monthOf(day) === shownMonth ? day : firstInMonth;
  const nextFree = shownMonth ? [...byDay.keys()].find((d) => monthOf(d) > shownMonth) ?? null : null;

  function goToStep(update: () => void) {
    update();
    // Beim Schrittwechsel an den Anfang des Inhalts, sonst steht man auf dem Handy mitten im Formular
    requestAnimationFrame(() => {
      const top = mainRef.current?.getBoundingClientRect().top ?? 0;
      if (top < 0) mainRef.current?.scrollIntoView({ block: "start" });
      mainRef.current?.focus({ preventScroll: true });
    });
  }

  function pickDay(d: string) {
    setDay(d);
    if (window.matchMedia("(max-width: 639px)").matches) {
      requestAnimationFrame(() => timesRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
    }
  }

  function finish(result: BookingResult) {
    goToStep(() => setDone(result));
    // Einbettende Seite informieren (z.B. für Tracking oder Weiterleitung)
    if (embed && window.parent !== window) {
      window.parent.postMessage({ type: "kalender:booked", start: new Date(result.start).toISOString(), event: event.slug }, "*");
    }
  }

  function chooseOtherTime(taken: boolean) {
    goToStep(() => setSelected(null));
    if (taken) reload();
  }

  const stubTime = done?.start ?? selected;
  const body = () => {
    if (done) return <Confirmation result={done} text={confirmationText} rescheduled={!!reschedule} embed={embed} anrede={anrede} />;
    if (negotiating) {
      return <NegotiationChat mode="new" org={org.slug} event={event.slug} anrede={anrede} onBack={() => goToStep(() => setNegotiating(false))} />;
    }
    if (selected && reschedule) {
      return <RescheduleConfirm token={reschedule.token} start={selected} onBack={chooseOtherTime} onDone={finish} />;
    }
    if (selected && intake) {
      return (
        <NegotiationChat
          key={selected}
          mode="intake"
          org={org.slug}
          event={event.slug}
          start={new Date(selected).toISOString()}
          startLabel={`${formatDay(dayInZone(selected, timeZone))}, ${formatTime(selected, timeZone)} Uhr`}
          intro={intake.intro}
          anrede={anrede}
          onBack={() => chooseOtherTime(false)}
        />
      );
    }
    if (selected) {
      return (
        <BookingForm org={org.slug} event={event.slug} start={selected} timeZone={timeZone} maxGuests={event.maxGuests} onBack={chooseOtherTime} onDone={finish} />
      );
    }
    return (
      <>
        <h2 className="text-xl font-bold">{reschedule ? "Neue Zeit auswählen" : "Zeit auswählen"}</h2>
        <div className="mt-5 grid gap-8 sm:grid-cols-[minmax(0,1fr)_11rem]">
          <div>
            <MonthCalendar
              month={shownMonth}
              today={today}
              freeDays={byDay}
              selectedDay={shownDay}
              loading={!browser || (!monthLoaded && !error)}
              canGoBack={!!shownMonth && !!thisMonth && shownMonth > thisMonth}
              canGoForward={!!shownMonth && !!lastMonth && shownMonth < lastMonth}
              onMonth={(delta) => {
                if (shownMonth) setMonth(addMonths(shownMonth, delta));
                setDay(null);
              }}
              onDay={pickDay}
            />
            <TimeZoneSelect
              label={tx.yourTimeZone}
              value={browser && timeZone}
              onChange={setChosenZone}
            />
          </div>
          <div ref={timesRef} className="scroll-mb-6">
            {error ? (
              <div className="space-y-3 text-sm">
                <p className="text-bad" role="alert">{error}</p>
                <button type="button" className="btn-secondary" onClick={reload}>Erneut versuchen</button>
              </div>
            ) : shownDay ? (
              <TimeList
                day={shownDay}
                times={byDay.get(shownDay)!}
                timeZone={timeZone}
                onPick={(start) => goToStep(() => setSelected(start))}
              />
            ) : monthLoaded ? (
              <div className="space-y-3 text-sm text-soft">
                <p>In diesem Monat ist nichts mehr frei.</p>
                {nextFree && (
                  <button
                    type="button"
                    className="btn-secondary h-auto whitespace-normal"
                    onClick={() => {
                      setMonth(monthOf(nextFree));
                      setDay(nextFree);
                    }}
                  >
                    Nächster freier Tag: {formatDay(nextFree)}
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-2" aria-label="Freie Zeiten werden geladen">
                <div className="skeleton mb-4 h-5 w-32" />
                {Array.from({ length: 6 }, (_, i) => (
                  <div key={i} className="skeleton h-11" />
                ))}
              </div>
            )}
          </div>
        </div>
        {negotiationEnabled && !reschedule && (
          <p className="mt-8 border-t border-line pt-5 text-sm text-soft">
            Keine passende Zeit dabei?{" "}
            <button type="button" className="link" onClick={() => goToStep(() => setNegotiating(true))}>
              {tx.tellUsWhen}
            </button>
          </p>
        )}
      </>
    );
  };

  const mark = <OrgMark name={org.name} logoUrl={org.logoUrl} inverted />;
  const step = done ? "done" : negotiating ? "chat" : selected ? "form" : "time";
  return (
    <div className="booking-card">
      <aside className="booking-stub flex flex-col gap-5 p-6 sm:p-8 min-[900px]:gap-8">
        {org.href && !embed ? <a href={org.href} className="self-start">{mark}</a> : mark}
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{event.title}</h1>
          <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium min-[900px]:flex-col">
            <Fact icon="clock">{event.durationMin} Minuten</Fact>
            <Fact icon={event.location === "Vor Ort" ? "pin" : event.location === "Telefon" ? "chat" : "video"}>{event.location}</Fact>
            {event.hostNames.length > 0 && <Fact icon="user">{event.hostNames.join(", ")}</Fact>}
          </ul>
        </div>
        {event.description && step === "time" && <p className="whitespace-pre-line text-sm">{event.description}</p>}
        {reschedule && (
          <p className="text-sm">
            Bisher: {reschedule.currentLabel}
            {!done && (
              <>
                <br />
                <a href={`/booking/${reschedule.token}`} className="font-semibold underline underline-offset-4">Termin so lassen</a>
              </>
            )}
          </p>
        )}
        {stubTime && (
          <div className="step-in mt-auto border-t border-dashed border-current pt-5" aria-live="polite">
            <p className="text-sm font-medium">{formatDay(dayInZone(stubTime, timeZone))}</p>
            <p className="mt-1 text-3xl font-bold tabular-nums tracking-tight">
              {formatTime(stubTime, timeZone)}
              <span className="section-title"> bis {formatTime(stubTime + event.durationMin * 60_000, timeZone)}</span>
            </p>
          </div>
        )}
      </aside>
      <section ref={mainRef} tabIndex={-1} className="min-w-0 p-5 outline-none sm:p-8 min-[900px]:pl-10">
        <div key={step} className={step === "time" ? "" : "step-in"}>{body()}</div>
      </section>
    </div>
  );
}

function Fact({ icon, children }: { icon: IconName; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-2">
      <Icon name={icon} className="h-[1.125rem] w-[1.125rem]" />
      <span>{children}</span>
    </li>
  );
}
