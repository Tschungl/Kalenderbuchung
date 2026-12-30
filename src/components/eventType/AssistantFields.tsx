"use client";

import { useState } from "react";
import { DurationField } from "@/components/ui/DurationField";
import { Switch } from "@/components/ui/Switch";
import type { NegotiationRules } from "@/lib/negotiation/rules";

/** Regeln, nach denen der KI-Assistent andere Zeiten aushandelt. Ausgeschaltet bleiben sie im Formular, damit sie nicht verloren gehen. */
export function AssistantFields({ rules, unused }: { rules: NegotiationRules; /** Der ganze Abschnitt ist gerade ausgeblendet */ unused: boolean }) {
  const [negotiates, setNegotiates] = useState(rules.enabled);
  const [autoBook, setAutoBook] = useState(rules.autoBookExtended);
  return (
    <>
      <Switch
        name="neg_enabled"
        label="Andere Zeiten aushandeln"
        hint="Passt keine freie Zeit, sucht der KI-Assistent im Chat eine Alternative in dem Rahmen, den du hier festlegst."
        checked={negotiates}
        onChange={(e) => setNegotiates(e.target.checked)}
      />
      <div hidden={!negotiates} className="space-y-5">
        <div className="grid gap-5 sm:grid-cols-2">
          <fieldset>
            <legend className="label">Mögliche Uhrzeiten, Montag bis Freitag</legend>
            <div className="flex items-center gap-2 text-sm">
              <input className="input w-28" type="time" name="neg_extendedStart" aria-label="Frühester Beginn" defaultValue={rules.extendedStart} required={negotiates && !unused} />
              bis
              <input className="input w-28" type="time" name="neg_extendedEnd" aria-label="Spätestes Ende" defaultValue={rules.extendedEnd} required={negotiates && !unused} />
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
