"use client";

import Link from "next/link";
import { useState } from "react";
import type { EventType } from "@prisma/client";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { DurationField } from "@/components/ui/DurationField";
import { SaveBar } from "@/components/ui/SaveBar";
import { Section } from "@/components/ui/Section";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import { MAX_DURATION_MIN } from "@/lib/availability";
import type { ActionState } from "@/lib/formAction";
import type { IntakeConfig } from "@/lib/intake";
import type { NegotiationRules } from "@/lib/negotiation/rules";
import { slugify } from "@/lib/slug";
import { LANGUAGES } from "@/lib/texts/voice";
import { AssistantFields } from "./AssistantFields";
import { HostPicker, type Host, type Member } from "./HostPicker";
import { newQuestion } from "./IntakeEditor";
import { IntakeFields } from "./IntakeFields";
import { LocationField } from "./LocationField";

export type EventTypeValues = Pick<
  EventType,
  | "title" | "slug" | "description" | "durationMin" | "bufferBeforeMin" | "bufferAfterMin" | "minNoticeMin" | "maxDaysAhead"
  | "slotStepMin" | "mode" | "locationType" | "locationValue" | "maxGuests" | "active" | "listed" | "maxPerDay" | "maxPerWeek" | "changeNoticeMin"
  | "requiresConfirmation" | "language"
> & { hosts: Host[]; intake: IntakeConfig; negotiation: NegotiationRules };

const DURATIONS = [15, 30, 45, 60, 90];
const BREAKS = [0, 5, 10, 15, 20, 30, 45, 60, 90, 120];
const STEPS = [5, 10, 15, 20, 30, 45, 60, 90, 120];
const GUESTS = [0, 1, 2, 3, 5, 10, 20];
const VISIBILITY = [
  { value: "public", label: "Öffentlich", hint: "Steht auf der Buchungsseite" },
  { value: "link", label: "Nur mit Link", hint: "Buchbar, aber auf der Buchungsseite nicht aufgeführt" },
  { value: "off", label: "Pausiert", hint: "Auch über den Link nicht buchbar" },
];
const minutes = (n: number) => (n % 60 === 0 ? (n === 60 ? "1 Stunde" : `${n / 60} Stunden`) : `${n} Minuten`);
/** Bietet auch Werte an, die früher frei eingetippt wurden */
const withCurrent = (choices: number[], current: number) => [...new Set([...choices, current])].sort((a, b) => a - b);

export function EventTypeForm({
  action,
  values: et,
  members,
  linkPrefix,
  usualLanguage,
  assistantReady,
}: {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  values: EventTypeValues;
  members: Member[];
  /** Adresse der Buchungsseite, z.B. „cal.firma.de/muster/“ */
  linkPrefix: string;
  /** Aus der Gestaltung. null = wie im Browser des Kunden */
  usualLanguage: EventType["language"];
  assistantReady: boolean;
}) {
  const [title, setTitle] = useState(et.title);
  const [duration, setDuration] = useState(String(et.durationMin));
  const [asks, setAsks] = useState({ enabled: et.intake.enabled, questions: et.intake.questions });
  const asksPhone = asks.enabled && asks.questions.some((q) => q.kind === "phone");
  const askPhone = () =>
    setAsks(({ enabled, questions }) => {
      const kept = enabled ? questions.filter((q) => q.text.trim()) : [];
      return { enabled: true, questions: [...kept, newQuestion(kept, { text: "Telefonnummer", kind: "phone" })] };
    });
  return (
    <ActionForm action={action} hideMessage className="space-y-8">
      <Section title="Grundlagen" text="Titel, Beschreibung und Dauer sehen Kunden auf der Buchungsseite.">
        <div>
          <label className="label" htmlFor="title">Titel</label>
          <input className="input" id="title" name="title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="z.B. Erstgespräch" maxLength={120} required />
        </div>
        <div>
          <label className="label" htmlFor="description">Beschreibung <span className="font-normal text-muted">(optional)</span></label>
          <textarea className="input" id="description" name="description" rows={3} maxLength={5000} defaultValue={et.description ?? ""} placeholder="Worum geht es, und was sollte man mitbringen?" />
        </div>
        <fieldset>
          <legend className="label">Dauer</legend>
          <div className="flex flex-wrap items-center gap-2">
            {DURATIONS.map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={duration === String(n)}
                onClick={() => setDuration(String(n))}
                className={`min-h-10 rounded-lg border px-3 text-sm font-semibold tabular-nums ${duration === String(n) ? "border-accent bg-accent text-on-accent" : "border-line-strong hover:border-muted"}`}
              >
                {n} Min.
              </button>
            ))}
            <label className="flex items-center gap-2 text-sm text-soft">
              <input className="input w-20" type="number" name="durationMin" min={5} max={MAX_DURATION_MIN} required value={duration} onChange={(e) => setDuration(e.target.value)} aria-label="Dauer in Minuten" />
              Minuten
            </label>
          </div>
        </fieldset>
        <div>
          <label className="label" htmlFor="slug">Adresse</label>
          <div className="flex flex-wrap items-center gap-x-1 gap-y-2 text-sm text-muted">
            <span className="[overflow-wrap:anywhere]">{linkPrefix}</span>
            <input
              className="input min-w-40 flex-1"
              id="slug"
              name="slug"
              maxLength={60}
              defaultValue={et.slug}
              placeholder={slugify(title, "aus dem Titel")}
              onBlur={(e) => {
                if (e.target.value) e.target.value = slugify(e.target.value);
              }}
            />
          </div>
          {et.slug && <p className="hint">Wenn du die Adresse änderst, funktionieren schon verschickte Links nicht mehr.</p>}
        </div>
        <div>
          <label className="label" htmlFor="language">Sprache für Kunden</label>
          <Select id="language" name="language" defaultValue={et.language ?? ""} className="sm:w-80">
            <option value="">Wie in der Gestaltung ({usualLanguage ? LANGUAGES[usualLanguage] : "nach Browser"})</option>
            {Object.entries(LANGUAGES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </Select>
        </div>
        <fieldset>
          <legend className="label">Sichtbarkeit</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {VISIBILITY.map(({ value, label, hint }) => (
              <label key={value} className="choice">
                <input type="radio" name="visibility" value={value} defaultChecked={value === (!et.active ? "off" : et.listed ? "public" : "link")} className="mt-0.5" />
                <span>
                  <span className="block font-semibold">{label}</span>
                  <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted">{hint}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </Section>

      <Section title="Ort" text="Steht in der Einladung und in jeder E-Mail.">
        <LocationField type={et.locationType} value={et.locationValue ?? ""} askPhone={asksPhone ? undefined : askPhone} />
      </Section>

      <Section title="Gastgeber" text="Wer die Termine annimmt. Freie Zeiten kommen aus den Kalendern dieser Personen.">
        <HostPicker members={members} mode={et.mode} hosts={et.hosts} />
        <div className="border-t border-line pt-5">
          <Switch
            name="requiresConfirmation"
            label="Jeden Termin erst bestätigen"
            hint="Kunden stellen eine Anfrage und die Zeit ist reserviert. Der Termin steht, sobald ein Gastgeber zusagt."
            defaultChecked={et.requiresConfirmation}
          />
        </div>
      </Section>

      <Section title="Buchbare Zeiten" text="Grenzen zusätzlich zu den Arbeitszeiten der Gastgeber.">
        <div className="grid gap-5 sm:grid-cols-2">
          <DurationField name="minNoticeMin" label="Frühestens buchbar" value={et.minNoticeMin} max={60 * 24 * 30} suffix="vorher" />
          <div>
            <label className="label" htmlFor="maxDaysAhead">Spätestens buchbar</label>
            <div className="flex items-center gap-2 text-sm text-soft">
              <input className="input w-20" type="number" id="maxDaysAhead" name="maxDaysAhead" min={1} max={365} required defaultValue={et.maxDaysAhead} />
              Tage im Voraus
            </div>
          </div>
          <div>
            <label className="label" htmlFor="bufferBeforeMin">Pause davor</label>
            <Select id="bufferBeforeMin" name="bufferBeforeMin" defaultValue={et.bufferBeforeMin}>
              {withCurrent(BREAKS, et.bufferBeforeMin).map((n) => <option key={n} value={n}>{n ? minutes(n) : "Keine"}</option>)}
            </Select>
          </div>
          <div>
            <label className="label" htmlFor="bufferAfterMin">Pause danach</label>
            <Select id="bufferAfterMin" name="bufferAfterMin" defaultValue={et.bufferAfterMin}>
              {withCurrent(BREAKS, et.bufferAfterMin).map((n) => <option key={n} value={n}>{n ? minutes(n) : "Keine"}</option>)}
            </Select>
          </div>
          <div>
            <label className="label" htmlFor="slotStepMin">Startzeiten</label>
            <Select id="slotStepMin" name="slotStepMin" defaultValue={et.slotStepMin}>
              {withCurrent(STEPS, et.slotStepMin).map((n) => <option key={n} value={n}>{n === 60 ? "Jede Stunde" : `Alle ${minutes(n)}`}</option>)}
            </Select>
          </div>
          <DurationField name="changeNoticeMin" label="Absagen und Verschieben möglich bis" value={et.changeNoticeMin} max={60 * 24 * 30} suffix="vorher" hint="0 heißt: bis zum Beginn. Für dein Team gilt die Frist nicht." />
        </div>
        <fieldset>
          <legend className="label">Höchstens so viele Termine <span className="font-normal text-muted">(leer lassen für beliebig viele)</span></legend>
          <div className="flex flex-wrap gap-x-6 gap-y-3 text-sm text-soft">
            <label className="flex items-center gap-2">
              <input className="input w-20" type="number" name="maxPerDay" min={1} max={100} defaultValue={et.maxPerDay ?? ""} />
              pro Tag
            </label>
            <label className="flex items-center gap-2">
              <input className="input w-20" type="number" name="maxPerWeek" min={1} max={500} defaultValue={et.maxPerWeek ?? ""} />
              pro Woche
            </label>
          </div>
        </fieldset>
      </Section>

      <Section title="Buchungsformular" text="Was Kunden beim Buchen angeben. Nach Name und E-Mail wird immer gefragt.">
        <IntakeFields intake={et.intake} {...asks} onChange={(change) => setAsks((now) => ({ ...now, ...change }))} assistantReady={assistantReady} />
        <div className="border-t border-line pt-5">
          <label className="label" htmlFor="maxGuests">Kunden dürfen mitbringen</label>
          <Select id="maxGuests" name="maxGuests" defaultValue={et.maxGuests} className="sm:w-64">
            {withCurrent(GUESTS, et.maxGuests).map((n) => <option key={n} value={n}>{n === 0 ? "Niemanden" : n === 1 ? "Eine Person" : `Bis zu ${n} Personen`}</option>)}
          </Select>
        </div>
      </Section>

      <Section title="KI-Assistent" text="Hilft Kunden im Chat, wenn keine freie Zeit passt.">
        {!assistantReady && (
          <p className="rounded-lg bg-warn-wash px-3 py-2 text-sm text-warn">
            Der Assistent ist auf diesem Server noch nicht eingerichtet. Bis dahin buchen Kunden ohne Chat, deine Angaben hier bleiben gespeichert.
          </p>
        )}
        <AssistantFields rules={et.negotiation} />
      </Section>

      <SaveBar>
        <SubmitButton busy="Wird gespeichert…">{et.slug ? "Änderungen speichern" : "Meeting-Typ anlegen"}</SubmitButton>
        <Link href="/dashboard" className="btn-secondary">{et.slug ? "Zurück" : "Abbrechen"}</Link>
      </SaveBar>
    </ActionForm>
  );
}
