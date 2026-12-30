"use client";

import type { LocationType } from "@prisma/client";
import dynamic from "next/dynamic";
import { Activity, Suspense, useRef, useState } from "react";
import { OrgMark } from "@/components/OrgMark";
import { Icon, type IconName } from "@/components/ui/Icon";
import { LinkedText } from "@/components/ui/LinkedText";
import type { Booked } from "@/lib/bookedResult";
import { formatDay } from "@/lib/calendarGrid";
import type { IntakeQuestion } from "@/lib/intake";
import type { StartTimes } from "@/lib/slots";
import type { HostOption } from "@/lib/wish";
import { dayInZone, formatTime } from "@/lib/zone";
import { BookingForm } from "./BookingForm";
import { Confirmation } from "./Confirmation";
import { DurationPicker } from "./DurationPicker";
import { HostChoice } from "./HostChoice";
import { RescheduleConfirm } from "./RescheduleConfirm";
import { PickerSkeleton, TimePicker, type BookablePeriod, type RenderedWith } from "./TimePicker";
import { useTexts } from "./VoiceProvider";

// Der Chat wird erst geladen, wenn ihn jemand öffnet
const NegotiationChat = dynamic(() => import("@/components/NegotiationChat").then((m) => m.NegotiationChat), {
  loading: () => <div className="skeleton h-64" />,
});

/** Bestehende Buchung, die eine andere Zeit bekommen soll */
export type RescheduleInfo = {
  token: string;
  /** Bisherige Zeit */
  currentLabel: string;
  /** Es ist selbst noch eine offene Anfrage */
  pending: boolean;
};

export type BookingCardProps = {
  org: { slug: string; name: string; logoUrl: string | null; href?: string; privacyUrl: string | null };
  event: {
    slug: string;
    title: string;
    description: string | null;
    /** Ausgewählt, solange der Kunde nichts anderes wählt */
    durationMin: number;
    /** Alle Längen, die zur Wahl stehen, aufsteigend */
    durations: number[];
    maxGuests: number;
    /** Mehrere Kunden buchen denselben Termin. Die Plätze fehlen, wenn Kunden sie nicht sehen sollen. */
    group: { seats: number | null } | null;
    period: BookablePeriod | null;
    maxDaysAhead: number;
    locationType: LocationType;
    /** Adresse oder Hinweis zum Telefonat */
    place: string | null;
    hostNames: string[];
    /** Eine dieser Personen übernimmt den Termin, sonst sind alle dabei */
    oneHost: boolean;
    /** Unter ihnen wählt der Kunde. Leer = keine Wahl */
    hosts: HostOption[];
    /** Schon ausgewählte Person */
    host?: string;
  };
  /** Freie Zeiten, die der Server schon beim Rendern abfragt */
  initial: Promise<StartTimes | null>;
  rendered: RenderedWith;
  confirmationText?: string | null;
  /** Der Termin steht erst, wenn ein Gastgeber zustimmt */
  asRequest?: boolean;
  /** Dasselbe für Termine, die der Assistent vereinbart */
  chatAsRequest?: boolean;
  embed?: boolean;
  negotiationEnabled?: boolean;
  /** Fragen im Chat: Die Buchung läuft über den Assistenten */
  intake?: { intro: string };
  /** Fragen im Buchungsformular */
  questions: IntakeQuestion[];
  /** Nach dem Termin soll es eine Nachricht geben, aber nur mit Zustimmung */
  asksFollowUp?: boolean;
  /** Gesetzt, wenn verschoben statt neu gebucht wird */
  reschedule?: RescheduleInfo;
};

type Picked = {
  start: number;
  timeZone: string;
  duration: number;
  /** Freie Plätze, soweit bekannt */
  seats?: number;
  /** Ausgesuchte Person, leer = egal. Fehlt, wenn es nichts zu wählen gibt */
  host?: string;
};

const LOCATION_ICON: Partial<Record<LocationType, IconName>> = { IN_PERSON: "pin", PHONE: "phone", CUSTOM_LINK: "link" };

export function BookingCard({ org, event, initial, rendered, confirmationText, asRequest, chatAsRequest, embed, negotiationEnabled, intake, questions, asksFollowUp, reschedule }: BookingCardProps) {
  const tx = useTexts();
  const [duration, setDuration] = useState(event.durationMin);
  const [host, setHost] = useState(event.hosts.length ? (event.host ?? "") : undefined);
  const [picked, setPicked] = useState<Picked | null>(null);
  /** Zeit, für die das Formular ausgefüllt wird. Bleibt stehen, während jemand eine andere sucht. */
  const [formTime, setFormTime] = useState<Picked | null>(null);
  const [reloads, setReloads] = useState(0);
  const [negotiating, setNegotiating] = useState(false);
  const [done, setDone] = useState<Booked | null>(null);
  const mainRef = useRef<HTMLDivElement>(null);
  const step = done ? "done" : negotiating ? "chat" : picked ? "form" : "time";
  const inChat = negotiating || (!!intake && !!picked);
  const followUpFrom = asksFollowUp ? org.name : undefined;
  const chosen = event.hosts.find((h) => h.id === host);
  const withWhom = done?.hostName ?? chosen?.name ?? (event.oneHost ? tx.oneOf(event.hostNames) : event.hostNames.join(", "));

  function goToStep(update: () => void) {
    update();
    // Beim Schrittwechsel an den Anfang des Inhalts, sonst steht man auf dem Handy mitten im Formular
    requestAnimationFrame(() => {
      const top = mainRef.current?.getBoundingClientRect().top ?? 0;
      if (top < 0) mainRef.current?.scrollIntoView({ block: "start" });
      // Wer auf der Webseite außen herum schon weitermacht, behält dort die Tastatur
      if (!embed || document.hasFocus()) mainRef.current?.focus({ preventScroll: true });
    });
  }

  function finish(result: Booked) {
    goToStep(() => {
      setDone(result);
      setFormTime(null);
    });
    const { start, pending, continueAt } = result;
    // Eingebettet erfährt es die Webseite außen herum. Sie leitet auch weiter, sonst käme die nächste Seite in den Rahmen.
    if (embed && window.parent !== window) window.parent.postMessage({ type: "kalender:booked", start, event: event.slug, pending, continueAt }, "*");
    else if (continueAt) window.location.assign(continueAt);
  }

  function pick(time: Picked) {
    goToStep(() => {
      setPicked(time);
      if (!intake && !reschedule) setFormTime(time);
    });
  }

  function chooseOtherTime(taken: boolean) {
    goToStep(() => setPicked(null));
    if (taken) setReloads((n) => n + 1);
  }

  /** Alles nach der Zeitauswahl, außer dem Buchungsformular */
  const later = () => {
    if (done) return <Confirmation result={done} place={event.place} text={confirmationText} rescheduled={!!reschedule} embed={embed} />;
    if (negotiating) {
      return <NegotiationChat mode="new" asRequest={chatAsRequest} org={org.slug} event={event.slug} duration={duration} host={host} followUpFrom={followUpFrom} privacyUrl={org.privacyUrl} onBack={() => goToStep(() => setNegotiating(false))} onBooked={finish} />;
    }
    if (!picked) return null;
    const { start, timeZone } = picked;
    if (reschedule) {
      return <RescheduleConfirm token={reschedule.token} start={start} host={picked.host} pending={reschedule.pending} asRequest={asRequest} group={!!event.group} onBack={chooseOtherTime} onDone={finish} />;
    }
    if (intake) {
      return (
        <NegotiationChat
          mode="intake"
          asRequest={chatAsRequest}
          org={org.slug}
          event={event.slug}
          duration={picked.duration}
          host={picked.host}
          start={new Date(start).toISOString()}
          startLabel={`${formatDay(dayInZone(start, timeZone), tx.locale)}, ${tx.time(formatTime(start, timeZone))}`}
          intro={intake.intro}
          followUpFrom={followUpFrom}
          privacyUrl={org.privacyUrl}
          onBack={() => chooseOtherTime(false)}
          onBooked={finish}
        />
      );
    }
    return null;
  };
  const laterView = later();

  const mark = <OrgMark name={org.name} logoUrl={org.logoUrl} inverted />;
  return (
    <div className="booking-card">
      <aside className="booking-stub flex flex-col gap-5 p-6 sm:p-8 min-[900px]:gap-8">
        {org.href && !embed ? <a href={org.href} className="self-start">{mark}</a> : mark}
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{event.title}</h1>
          <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium min-[900px]:flex-col">
            <Fact icon="clock">{tx.minutes(picked?.duration ?? duration)}</Fact>
            <Fact icon={LOCATION_ICON[event.locationType] ?? "video"}>
              {tx.location[event.locationType]}
              {event.place && <span className="block font-normal [overflow-wrap:anywhere]">{event.place}</span>}
            </Fact>
            {event.group && <Fact icon="people">{tx.groupOf(event.group.seats)}</Fact>}
            {withWhom && <Fact icon="user">{withWhom}</Fact>}
            {(inChat ? chatAsRequest : asRequest) && !done && <Fact icon="check">{tx.confirmedByHost}</Fact>}
          </ul>
        </div>
        {event.description && step === "time" && <LinkedText className="text-sm">{event.description}</LinkedText>}
        {reschedule && (
          <p className="text-sm">
            {(reschedule.pending ? tx.requestedFor : tx.previously)(reschedule.currentLabel)}
            {!done && (
              <>
                <br />
                <a href={`/booking/${reschedule.token}`} className="font-semibold underline underline-offset-4">{reschedule.pending ? tx.keepRequest : tx.keepBooking}</a>
              </>
            )}
          </p>
        )}
        {picked && (
          <div className="step-in mt-auto border-t border-dashed border-current pt-5" aria-live="polite">
            <p className="text-sm font-medium">{formatDay(dayInZone(picked.start, picked.timeZone), tx.locale)}</p>
            <p className="mt-1 text-3xl font-bold tabular-nums tracking-tight">
              {formatTime(picked.start, picked.timeZone)}
              <span className="section-title"> {tx.until(formatTime(picked.start + picked.duration * 60_000, picked.timeZone))}</span>
            </p>
          </div>
        )}
      </aside>
      <section ref={mainRef} tabIndex={-1} className="min-w-0 p-5 outline-none sm:p-8 min-[900px]:pl-10">
        {/* Bleibt im Hintergrund erhalten, damit beim Zurückgehen Monat, Tag und Zeiten noch da sind */}
        <Activity mode={step === "time" ? "visible" : "hidden"}>
          <h2 className="text-xl font-bold">{reschedule ? tx.chooseNewTime : tx.chooseTime}</h2>
          {host !== undefined && <HostChoice hosts={event.hosts} value={host} onChange={setHost} />}
          {event.durations.length > 1 && <DurationPicker durations={event.durations} value={duration} onChange={setDuration} />}
          <Suspense fallback={<PickerSkeleton />}>
            <TimePicker
              query={{ org: org.slug, event: event.slug, move: reschedule?.token }}
              durations={event.durations}
              duration={duration}
              host={chosen}
              period={event.period}
              maxDaysAhead={event.maxDaysAhead}
              initial={initial}
              rendered={rendered}
              reloadSignal={reloads}
              onPick={(start, timeZone, seats) => pick({ start, timeZone, duration, seats, host })}
            />
          </Suspense>
          {negotiationEnabled && !reschedule && (
            <p className="mt-8 border-t border-line pt-5 text-sm text-soft">
              {tx.nothingSuits}{" "}
              <button type="button" className="link" onClick={() => goToStep(() => setNegotiating(true))}>
                {tx.tellUsWhen}
              </button>
            </p>
          )}
        </Activity>
        {/* Ebenso das Formular: Wer eine andere Zeit wählt, soll nicht alles noch einmal eintippen */}
        {formTime && (
          <Activity mode={step === "form" ? "visible" : "hidden"}>
            <div className="step-in">
              <BookingForm
                org={org.slug}
                event={event.slug}
                start={formTime.start}
                duration={formTime.duration}
                host={formTime.host}
                timeZone={formTime.timeZone}
                maxGuests={Math.min(event.maxGuests, (formTime.seats ?? Infinity) - 1)}
                group={!!event.group}
                questions={questions}
                followUpFrom={followUpFrom}
                privacyUrl={org.privacyUrl}
                asRequest={asRequest}
                onBack={chooseOtherTime}
                onDone={finish}
              />
            </div>
          </Activity>
        )}
        {laterView && <div key={step} className="step-in">{laterView}</div>}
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
