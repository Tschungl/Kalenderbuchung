"use client";

import { useState } from "react";
import { DurationField } from "@/components/ui/DurationField";
import { Switch } from "@/components/ui/Switch";
import type { IntakeConfig } from "@/lib/negotiation/intake";
import type { NegotiationRules } from "@/lib/negotiation/rules";
import { IntakeEditor } from "./IntakeEditor";

/** KI-Assistent: Vorabfragen und Verhandlung. Ausgeschaltete Teile bleiben im Formular, damit ihre Angaben nicht verloren gehen. */
export function AssistantFields({ intake, rules }: { intake: IntakeConfig; rules: NegotiationRules }) {
  const [asks, setAsks] = useState(intake.enabled);
  const [negotiates, setNegotiates] = useState(rules.enabled);
  const [autoBook, setAutoBook] = useState(rules.autoBookExtended);
  return (
    <>
      <Switch
        name="intake_enabled"
        label="Fragen vor der Buchung"
        hint="Kunden klären im Chat, was du vorab wissen willst. Erst danach können sie buchen."
        checked={asks}
        onChange={(e) => setAsks(e.target.checked)}
      />
      <div hidden={!asks} className="space-y-5">
        <IntakeEditor initial={intake.questions} />
        <div>
          <label className="label" htmlFor="intake_intro">
            Einleitung über dem Chat <span className="font-normal text-muted">(optional)</span>
          </label>
          <input
            className="input"
            id="intake_intro"
            name="intake_intro"
            maxLength={500}
            defaultValue={intake.intro}
            placeholder="z.B. Damit unser Gespräch gut vorbereitet ist, klären wir vorab ein paar Punkte."
          />
        </div>
      </div>

      <div className="border-t border-line pt-5">
        <Switch
          name="neg_enabled"
          label="Andere Zeiten aushandeln"
          hint="Passt keine freie Zeit, sucht der Assistent im Chat eine Alternative in dem Rahmen, den du hier festlegst."
          checked={negotiates}
          onChange={(e) => setNegotiates(e.target.checked)}
        />
      </div>
      <div hidden={!negotiates} className="space-y-5">
        <div className="grid gap-5 sm:grid-cols-2">
          <fieldset>
            <legend className="label">Mögliche Uhrzeiten, Montag bis Freitag</legend>
            <div className="flex items-center gap-2 text-sm">
              <input className="input w-28" type="time" name="neg_extendedStart" aria-label="Frühester Beginn" defaultValue={rules.extendedStart} required={negotiates} />
              bis
              <input className="input w-28" type="time" name="neg_extendedEnd" aria-label="Spätestes Ende" defaultValue={rules.extendedEnd} required={negotiates} />
            </div>
          </fieldset>
          <DurationField name="neg_minNoticeMin" label="Kürzester Vorlauf" value={rules.minNoticeMin} max={60 * 24 * 30} suffix="vorher" />
        </div>
        <fieldset>
          <legend className="label">Zeiten außerhalb deiner Verfügbarkeit</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="choice">
              <input type="radio" name="neg_autoBook" value="" checked={!autoBook} onChange={() => setAutoBook(false)} className="mt-0.5" />
              <span>
                <span className="block font-semibold">Erst freigeben</span>
                <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted">Du bekommst eine E-Mail und entscheidest.</span>
              </span>
            </label>
            <label className="choice">
              <input type="radio" name="neg_autoBook" value="on" checked={autoBook} onChange={() => setAutoBook(true)} className="mt-0.5" />
              <span>
                <span className="block font-semibold">Sofort buchen</span>
                <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted">Gilt nur an Werktagen im Rahmen oben.</span>
              </span>
            </label>
          </div>
        </fieldset>
        <Switch name="neg_allowWeekends" label="Auch Wochenenden anbieten" hint="Dafür fragt der Assistent immer erst nach deiner Freigabe." defaultChecked={rules.allowWeekends} />
        <div>
          <label className="label" htmlFor="neg_instructions">
            Hinweise für den Assistenten <span className="font-normal text-muted">(optional)</span>
          </label>
          <textarea
            className="input"
            rows={2}
            id="neg_instructions"
            name="neg_instructions"
            maxLength={2000}
            defaultValue={rules.instructions}
            placeholder="z.B. Freitagnachmittags nur im Notfall anbieten."
          />
        </div>
        <div>
          <label className="label" htmlFor="neg_maxTurns">Nachrichten pro Gespräch</label>
          <div className="flex items-center gap-2 text-sm text-soft">
            höchstens
            <input className="input w-20" type="number" min={1} max={50} id="neg_maxTurns" name="neg_maxTurns" defaultValue={rules.maxTurns} />
          </div>
        </div>
      </div>
    </>
  );
}
