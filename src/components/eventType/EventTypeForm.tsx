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
import type { IntakeConfig } from "@/lib/negotiation/intake";
import type { NegotiationRules } from "@/lib/negotiation/rules";
import { slugify } from "@/lib/slug";
import { AssistantFields } from "./AssistantFields";
import { HostPicker, type Host, type Member } from "./HostPicker";
import { LocationField } from "./LocationField";

export type EventTypeValues = Pick<
  EventType,
  | "title" | "slug" | "description" | "durationMin" | "bufferBeforeMin" | "bufferAfterMin" | "minNoticeMin" | "maxDaysAhead"
  | "slotStepMin" | "mode" | "locationType" | "locationValue" | "maxGuests" | "active"
> & { hosts: Host[]; intake: IntakeConfig; negotiation: NegotiationRules };

const DURATIONS = [15, 30, 45, 60, 90];
const BREAKS = [0, 5, 10, 15, 20, 30, 45, 60, 90, 120];
const STEPS = [5, 10, 15, 20, 30, 45, 60, 90, 120];
const GUESTS = [0, 1, 2, 3, 5, 10, 20];
const minutes = (n: number) => (n % 60 === 0 ? (n === 60 ? "1 Stunde" : `${n / 60} Stunden`) : `${n} Minuten`);
/** Bietet auch Werte an, die früher frei eingetippt wurden */
const withCurrent = (choices: number[], current: number) => [...new Set([...choices, current])].sort((a, b) => a - b);

export function EventTypeForm({
  action,
  values: et,
  members,
  linkPrefix,
  assistantReady,
}: {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  values: EventTypeValues;
  members: Member[];
  /** Adresse der Buchungsseite, z.B. „cal.firma.de/muster/“ */
  linkPrefix: string;
  assistantReady: boolean;
}) {
  const [title, setTitle] = useState(et.title);
  const [duration, setDuration] = useState(String(et.durationMin));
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
        <Switch name="active" label="Auf der Buchungsseite anzeigen" hint="Ausgeblendete Meeting-Typen lassen sich auch über den Link nicht buchen." defaultChecked={et.active} />
      </Section>

      <Section title="Ort" text="Steht in der Einladung und in jeder E-Mail.">
        <LocationField type={et.locationType} value={et.locationValue ?? ""} />
      </Section>

      <Section title="Gastgeber" text="Wer die Termine annimmt. Freie Zeiten kommen aus den Kalendern dieser Personen.">
        <HostPicker members={members} mode={et.mode} hosts={et.hosts} />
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
          <div>
            <label className="label" htmlFor="maxGuests">Kunden dürfen mitbringen</label>
            <Select id="maxGuests" name="maxGuests" defaultValue={et.maxGuests}>
              {withCurrent(GUESTS, et.maxGuests).map((n) => <option key={n} value={n}>{n === 0 ? "Niemanden" : n === 1 ? "Eine Person" : `Bis zu ${n} Personen`}</option>)}
            </Select>
          </div>
        </div>
      </Section>

      <Section title="KI-Assistent" text="Chattet auf der Buchungsseite mit Kunden, bevor sie buchen oder wenn nichts passt.">
        {!assistantReady && (
          <p className="rounded-lg bg-warn-wash px-3 py-2 text-sm text-warn">
            Der Assistent ist auf diesem Server noch nicht eingerichtet. Bis dahin buchen Kunden ohne Chat, deine Angaben hier bleiben gespeichert.
          </p>
        )}
        <AssistantFields intake={et.intake} rules={et.negotiation} />
      </Section>

      <SaveBar>
        <SubmitButton busy="Wird gespeichert…">{et.slug ? "Änderungen speichern" : "Meeting-Typ anlegen"}</SubmitButton>
        <Link href="/dashboard" className="btn-secondary">{et.slug ? "Zurück" : "Abbrechen"}</Link>
      </SaveBar>
    </ActionForm>
  );
}
