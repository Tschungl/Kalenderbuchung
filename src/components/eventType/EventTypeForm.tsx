"use client";

import Link from "next/link";
import { useState } from "react";
import type { EventType } from "@prisma/client";
import { useT } from "@/components/TeamLanguage";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { DurationField } from "@/components/ui/DurationField";
import { SaveBar } from "@/components/ui/SaveBar";
import { Section } from "@/components/ui/Section";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import type { OwnHours } from "@/lib/bookable";
import type { FollowUp } from "@/lib/followUp";
import type { ActionState } from "@/lib/formAction";
import type { IntakeConfig } from "@/lib/intake";
import type { NegotiationRules } from "@/lib/negotiation/rules";
import { isGroup } from "@/lib/seats";
import { slugify } from "@/lib/slug";
import { both, type T } from "@/lib/texts/team";
import { LANGUAGES } from "@/lib/texts/voice";
import type { Translation } from "@/lib/translation";
import { AfterBookingFields, FollowUpFields } from "./AfterBookingFields";
import { AssistantFields } from "./AssistantFields";
import { DurationFields } from "./DurationFields";
import { GroupFields } from "./GroupFields";
import { HostPicker, type Host, type Member, type PersonalLink } from "./HostPicker";
import { newQuestion } from "./IntakeEditor";
import { IntakeFields } from "./IntakeFields";
import { LocationField } from "./LocationField";
import { TranslationFields } from "./TranslationFields";
import { HoursFields, PeriodFields } from "./TimeFields";

export type EventTypeValues = Pick<
  EventType,
  | "title" | "slug" | "description" | "durationMin" | "bufferBeforeMin" | "bufferAfterMin" | "minNoticeMin" | "maxDaysAhead"
  | "slotStepMin" | "mode" | "locationType" | "locationValue" | "maxGuests" | "active" | "listed" | "maxPerDay" | "maxPerWeek" | "changeNoticeMin"
  | "requiresConfirmation" | "hostChoice" | "language" | "moreDurations" | "bookableFrom" | "bookableUntil" | "customerNote" | "redirectUrl" | "seats" | "showSeats"
> & { hosts: Host[]; hours: OwnHours; intake: IntakeConfig; negotiation: NegotiationRules; followUp: FollowUp; translation: Translation };

const BREAKS = [0, 5, 10, 15, 20, 30, 45, 60, 90, 120];
const STEPS = [5, 10, 15, 20, 30, 45, 60, 90, 120];
const GUESTS = [0, 1, 2, 3, 5, 10, 20];
const VISIBILITY = [
  { value: "public", label: both("Öffentlich", "Public"), hint: both("Steht auf der Buchungsseite", "Listed on the booking page") },
  { value: "link", label: both("Nur mit Link", "Link only"), hint: both("Buchbar, aber auf der Buchungsseite nicht aufgeführt", "Can be booked, but is not listed on the booking page") },
  { value: "off", label: both("Pausiert", "Paused"), hint: both("Auch über den Link nicht buchbar", "Can’t be booked, not even using the link") },
];
const minutes = (n: number, t: T) => (n % 60 === 0 ? (n === 60 ? t("1 Stunde", "1 hour") : t(`${n / 60} Stunden`, `${n / 60} hours`)) : t(`${n} Minuten`, `${n} minutes`));
/** Bietet auch Werte an, die früher frei eingetippt wurden */
const withCurrent = (choices: number[], current: number) => [...new Set([...choices, current])].sort((a, b) => a - b);

export function EventTypeForm({
  action,
  values: et,
  members,
  personalLinks = [],
  linkPrefix,
  orgName,
  usualLanguage,
  assistantReady,
}: {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  values: EventTypeValues;
  members: Member[];
  personalLinks?: PersonalLink[];
  /** Adresse der Buchungsseite, z.B. „cal.firma.de/muster/“ */
  linkPrefix: string;
  orgName: string;
  /** Aus der Gestaltung. null = wie im Browser des Kunden */
  usualLanguage: EventType["language"];
  assistantReady: boolean;
}) {
  const t = useT();
  const [title, setTitle] = useState(et.title);
  // Bestätigung, wählbare Dauer und der KI-Assistent gehen nur mit einzelnen Kunden, siehe parseEventTypeForm
  const [group, setGroup] = useState(isGroup(et));
  const [asks, setAsks] = useState({ enabled: et.intake.enabled, questions: et.intake.questions });
  const asksPhone = asks.enabled && asks.questions.some((q) => q.kind === "phone");
  const askPhone = () =>
    setAsks(({ enabled, questions }) => {
      const kept = enabled ? questions.filter((q) => q.text.trim()) : [];
      return { enabled: true, questions: [...kept, newQuestion(kept, { text: t("Telefonnummer", "Phone number"), kind: "phone" })] };
    });
  return (
    <ActionForm action={action} hideMessage className="space-y-8">
      <Section title={t("Grundlagen", "Basics")} text={t("Titel, Beschreibung und Dauer sehen Kunden auf der Buchungsseite.", "Customers see the title, description and duration on the booking page.")}>
        <div>
          <label className="label" htmlFor="title">{t("Titel", "Title")}</label>
          <input className="input" id="title" name="title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("z.B. Erstgespräch", "e.g. Introductory call")} maxLength={120} required />
        </div>
        <div>
          <label className="label" htmlFor="description">{t("Beschreibung ", "Description ")}<span className="font-normal text-muted">{t("(optional)", "(optional)")}</span></label>
          <textarea className="input" id="description" name="description" rows={3} maxLength={5000} defaultValue={et.description ?? ""} placeholder={t("Worum geht es, und was sollte man mitbringen?", "What is it about, and what should people bring?")} />
        </div>
        <GroupFields group={group} onChange={setGroup} seats={et.seats} showSeats={et.showSeats} />
        <DurationFields durationMin={et.durationMin} moreDurations={et.moreDurations} fixed={group} />
        <div>
          <label className="label" htmlFor="slug">{t("Adresse", "Address")}</label>
          <div className="flex flex-wrap items-center gap-x-1 gap-y-2 text-sm text-muted">
            <span className="[overflow-wrap:anywhere]">{linkPrefix}</span>
            <input
              className="input min-w-40 flex-1"
              id="slug"
              name="slug"
              maxLength={60}
              defaultValue={et.slug}
              placeholder={slugify(title, t("aus dem Titel", "from the title"))}
              onBlur={(e) => {
                if (e.target.value) e.target.value = slugify(e.target.value);
              }}
            />
          </div>
          {et.slug && <p className="hint">{t("Links mit einer früheren Adresse führen weiter hierher.", "Links with an earlier address still lead here.")}</p>}
        </div>
        <div>
          <label className="label" htmlFor="language">{t("Sprache für Kunden", "Language for customers")}</label>
          <Select id="language" name="language" defaultValue={et.language ?? ""} className="sm:w-80">
            <option value="">{t("Wie in der Gestaltung (", "As set under Design (")}{usualLanguage ? t(LANGUAGES[usualLanguage]) : t("nach Browser", "browser language")})</option>
            {Object.entries(LANGUAGES).map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}
          </Select>
        </div>
        <fieldset>
          <legend className="label">{t("Sichtbarkeit", "Visibility")}</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {VISIBILITY.map(({ value, label, hint }) => (
              <label key={value} className="choice">
                <input type="radio" name="visibility" value={value} defaultChecked={value === (!et.active ? "off" : et.listed ? "public" : "link")} className="mt-0.5" />
                <span>
                  <span className="block font-semibold">{t(label)}</span>
                  <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted">{t(hint)}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </Section>

      <Section title={t("Ort", "Location")} text={t("Steht in der Einladung und in jeder E-Mail.", "Included in the invitation and in every email.")}>
        <LocationField type={et.locationType} value={et.locationValue ?? ""} askPhone={asksPhone ? undefined : askPhone} />
      </Section>

      <Section title={t("Gastgeber", "Hosts")} text={t("Wer die Termine annimmt. Freie Zeiten kommen aus den Kalendern dieser Personen.", "Who takes the appointments. Free times come from these people’s calendars.")}>
        <HostPicker members={members} mode={et.mode} hosts={et.hosts} hostChoice={et.hostChoice} links={personalLinks} group={group} />
        <div hidden={group} className="border-t border-line pt-5">
          <Switch
            name="requiresConfirmation"
            label={t("Jeden Termin erst bestätigen", "Confirm every appointment first")}
            hint={t("Kunden stellen eine Anfrage und die Zeit ist reserviert. Der Termin steht, sobald ein Gastgeber zusagt.", "Customers send a request and the time is reserved. The appointment is fixed once a host accepts.")}
            defaultChecked={et.requiresConfirmation}
          />
        </div>
      </Section>

      <Section title={t("Buchbare Zeiten", "Bookable times")} text={t("Was hier steht, gilt zusätzlich zu den Kalendern der Gastgeber.", "These settings apply in addition to the hosts’ calendars.")}>
        <HoursFields hours={et.hours} mixedZones={new Set(members.map((m) => m.timeZone)).size > 1} />
        <PeriodFields maxDaysAhead={et.maxDaysAhead} bookableFrom={et.bookableFrom} bookableUntil={et.bookableUntil} />
        <div className="grid gap-5 border-t border-line pt-5 sm:grid-cols-2">
          <DurationField name="minNoticeMin" label={t("Mindestvorlauf", "Minimum notice")} value={et.minNoticeMin} max={60 * 24 * 30} hint={t("So lange vor dem Beginn müssen Kunden spätestens buchen.", "The latest customers can book before the start.")} />
          <div>
            <label className="label" htmlFor="bufferBeforeMin">{t("Pause davor", "Break before")}</label>
            <Select id="bufferBeforeMin" name="bufferBeforeMin" defaultValue={et.bufferBeforeMin}>
              {withCurrent(BREAKS, et.bufferBeforeMin).map((n) => <option key={n} value={n}>{n ? minutes(n, t) : t("Keine", "None")}</option>)}
            </Select>
          </div>
          <div>
            <label className="label" htmlFor="bufferAfterMin">{t("Pause danach", "Break after")}</label>
            <Select id="bufferAfterMin" name="bufferAfterMin" defaultValue={et.bufferAfterMin}>
              {withCurrent(BREAKS, et.bufferAfterMin).map((n) => <option key={n} value={n}>{n ? minutes(n, t) : t("Keine", "None")}</option>)}
            </Select>
          </div>
          <div>
            <label className="label" htmlFor="slotStepMin">{t("Startzeiten", "Start times")}</label>
            <Select id="slotStepMin" name="slotStepMin" defaultValue={et.slotStepMin}>
              {withCurrent(STEPS, et.slotStepMin).map((n) => <option key={n} value={n}>{n === 60 ? t("Jede Stunde", "Every hour") : t(`Alle ${minutes(n, t)}`, `Every ${minutes(n, t)}`)}</option>)}
            </Select>
          </div>
          <DurationField name="changeNoticeMin" label={t("Absagen und Verschieben möglich bis", "Cancelling and rescheduling possible until")} value={et.changeNoticeMin} max={60 * 24 * 30} suffix={t("vorher", "before")} hint={t("0 heißt: bis zum Beginn. Für dein Team gilt die Frist nicht.", "0 means: until the start. The deadline does not apply to your team.")} />
        </div>
        <fieldset>
          <legend className="label">{t("Höchstens so viele Termine ", "Maximum number of appointments ")}<span className="font-normal text-muted">{t("(leer lassen für beliebig viele)", "(leave empty for no limit)")}</span></legend>
          <div className="flex flex-wrap gap-x-6 gap-y-3 text-sm text-soft">
            <label className="flex items-center gap-2">
              <input className="input w-20" type="number" name="maxPerDay" min={1} max={100} defaultValue={et.maxPerDay ?? ""} />
              {t("pro Tag", "per day")}
            </label>
            <label className="flex items-center gap-2">
              <input className="input w-20" type="number" name="maxPerWeek" min={1} max={500} defaultValue={et.maxPerWeek ?? ""} />
              {t("pro Woche", "per week")}
            </label>
          </div>
        </fieldset>
      </Section>

      <Section title={t("Buchungsformular", "Booking form")} text={t("Was Kunden beim Buchen angeben. Nach Name und E-Mail wird immer gefragt.", "What customers enter when booking. Name and email are always requested.")}>
        <IntakeFields intake={et.intake} {...asks} onChange={(change) => setAsks((now) => ({ ...now, ...change }))} assistantReady={assistantReady} onlyForm={group} />
        <div className="border-t border-line pt-5">
          <label className="label" htmlFor="maxGuests">{t("Kunden dürfen mitbringen", "Customers may bring")}</label>
          <Select id="maxGuests" name="maxGuests" defaultValue={et.maxGuests} className="sm:w-64">
            {withCurrent(GUESTS, et.maxGuests).map((n) => <option key={n} value={n}>{n === 0 ? t("Niemanden", "No one") : n === 1 ? t("Eine Person", "One person") : t(`Bis zu ${n} Personen`, `Up to ${n} people`)}</option>)}
          </Select>
        </div>
      </Section>

      <Section title={t("Nach der Buchung", "After booking")} text={t("Was Kunden erfahren, sobald sie gebucht haben, und wann du dich noch einmal meldest.", "What customers find out once they have booked, and when you get in touch again.")}>
        <AfterBookingFields customerNote={et.customerNote} redirectUrl={et.redirectUrl} />
        <div className="space-y-5 border-t border-line pt-5">
          <FollowUpFields followUp={et.followUp} orgName={orgName} />
        </div>
      </Section>

      <div hidden={group}>
        <Section title={t("KI-Assistent", "AI assistant")} text={t("Hilft Kunden im Chat, wenn keine freie Zeit passt.", "Helps customers in the chat if no free time suits them.")}>
          {!assistantReady && (
            <p className="rounded-lg bg-warn-wash px-3 py-2 text-sm text-warn">
              {t("Der Assistent ist auf diesem Server noch nicht eingerichtet. Bis dahin buchen Kunden ohne Chat, deine Angaben hier bleiben gespeichert.", "The assistant has not been set up on this server yet. Until then, customers book without the chat, and your settings here are kept.")}
            </p>
          )}
          <AssistantFields rules={et.negotiation} unused={group} />
        </Section>
      </div>

      <Section title={t("Übersetzung", "Translation")} text={t("Kunden, die die Seite in der anderen Sprache lesen, sehen deine Fragen und alle anderen Texte dieses Meeting-Typs übersetzt.", "Customers who read the page in the other language see your questions and all other texts of this meeting type translated.")}>
        <TranslationFields translation={et.translation} byBrowser={!(et.language ?? usualLanguage)} assistantReady={assistantReady} />
      </Section>

      <SaveBar>
        <SubmitButton busy={t("Wird gespeichert…", "Saving…")}>{et.slug ? t("Änderungen speichern", "Save changes") : t("Meeting-Typ anlegen", "Create meeting type")}</SubmitButton>
        <Link href="/dashboard" className="btn-secondary">{et.slug ? t("Zurück", "Back") : t("Abbrechen", "Cancel")}</Link>
      </SaveBar>
    </ActionForm>
  );
}
