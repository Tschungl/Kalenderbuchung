"use client";

import dynamic from "next/dynamic";
import { Activity, Suspense, useRef, useState } from "react";
import { OrgMark } from "@/components/BrandedPage";
import { Icon, type IconName } from "@/components/ui/Icon";
import { formatDay } from "@/lib/calendarGrid";
import { t, type Anrede } from "@/lib/salutation";
import type { StartTimes } from "@/lib/slots";
import { dayInZone, formatTime } from "@/lib/zone";
import { BookingForm, type BookingResult } from "./BookingForm";
import { Confirmation } from "./Confirmation";
import { RescheduleConfirm } from "./RescheduleConfirm";
import { PickerSkeleton, TimePicker, type RenderedWith } from "./TimePicker";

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
  rendered: RenderedWith;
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

type Picked = { start: number; timeZone: string };

export function BookingCard({ org, event, initial, rendered, confirmationText, embed, negotiationEnabled, intake, anrede, reschedule }: BookingCardProps) {
  const tx = t(anrede);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [reloads, setReloads] = useState(0);
  const [negotiating, setNegotiating] = useState(false);
  const [done, setDone] = useState<BookingResult | null>(null);
  const mainRef = useRef<HTMLDivElement>(null);
  const step = done ? "done" : negotiating ? "chat" : picked ? "form" : "time";

  function goToStep(update: () => void) {
    update();
    // Beim Schrittwechsel an den Anfang des Inhalts, sonst steht man auf dem Handy mitten im Formular
    requestAnimationFrame(() => {
      const top = mainRef.current?.getBoundingClientRect().top ?? 0;
      if (top < 0) mainRef.current?.scrollIntoView({ block: "start" });
      mainRef.current?.focus({ preventScroll: true });
    });
  }

  function finish(result: BookingResult) {
    goToStep(() => setDone(result));
    // Einbettende Seite informieren (z.B. für Tracking oder Weiterleitung)
    if (embed && window.parent !== window) {
      window.parent.postMessage({ type: "kalender:booked", start: new Date(result.start).toISOString(), event: event.slug }, "*");
    }
  }

  function chooseOtherTime(taken: boolean) {
    goToStep(() => setPicked(null));
    if (taken) setReloads((n) => n + 1);
  }

  const later = () => {
    if (done) return <Confirmation result={done} text={confirmationText} rescheduled={!!reschedule} embed={embed} anrede={anrede} />;
    if (negotiating) {
      return <NegotiationChat mode="new" org={org.slug} event={event.slug} anrede={anrede} onBack={() => goToStep(() => setNegotiating(false))} />;
    }
    if (!picked) return null;
    const { start, timeZone } = picked;
    if (reschedule) return <RescheduleConfirm token={reschedule.token} start={start} onBack={chooseOtherTime} onDone={finish} />;
    if (intake) {
      return (
        <NegotiationChat
          mode="intake"
          org={org.slug}
          event={event.slug}
          start={new Date(start).toISOString()}
          startLabel={`${formatDay(dayInZone(start, timeZone))}, ${formatTime(start, timeZone)} Uhr`}
          intro={intake.intro}
          anrede={anrede}
          onBack={() => chooseOtherTime(false)}
        />
      );
    }
    return <BookingForm org={org.slug} event={event.slug} start={start} timeZone={timeZone} maxGuests={event.maxGuests} onBack={chooseOtherTime} onDone={finish} />;
  };

  const mark = <OrgMark name={org.name} logoUrl={org.logoUrl} inverted />;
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
        {picked && (
          <div className="step-in mt-auto border-t border-dashed border-current pt-5" aria-live="polite">
            <p className="text-sm font-medium">{formatDay(dayInZone(picked.start, picked.timeZone))}</p>
            <p className="mt-1 text-3xl font-bold tabular-nums tracking-tight">
              {formatTime(picked.start, picked.timeZone)}
              <span className="section-title"> bis {formatTime(picked.start + event.durationMin * 60_000, picked.timeZone)}</span>
            </p>
          </div>
        )}
      </aside>
      <section ref={mainRef} tabIndex={-1} className="min-w-0 p-5 outline-none sm:p-8 min-[900px]:pl-10">
        {/* Bleibt im Hintergrund erhalten, damit beim Zurückgehen Monat, Tag und Zeiten noch da sind */}
        <Activity mode={step === "time" ? "visible" : "hidden"}>
          <h2 className="text-xl font-bold">{reschedule ? "Neue Zeit auswählen" : "Zeit auswählen"}</h2>
          <Suspense fallback={<PickerSkeleton />}>
            <TimePicker
              org={org.slug}
              event={event.slug}
              maxDaysAhead={event.maxDaysAhead}
              initial={initial}
              rendered={rendered}
              move={reschedule?.token}
              reloadSignal={reloads}
              zoneLabel={tx.yourTimeZone}
              onPick={(start, timeZone) => goToStep(() => setPicked({ start, timeZone }))}
            />
          </Suspense>
          {negotiationEnabled && !reschedule && (
            <p className="mt-8 border-t border-line pt-5 text-sm text-soft">
              Keine passende Zeit dabei?{" "}
              <button type="button" className="link" onClick={() => goToStep(() => setNegotiating(true))}>
                {tx.tellUsWhen}
              </button>
            </p>
          )}
        </Activity>
        {step !== "time" && <div key={step} className="step-in">{later()}</div>}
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
