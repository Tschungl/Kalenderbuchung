"use client";

import { useState } from "react";
import { WeekEditor } from "@/components/dashboard/WeekEditor";
import { DurationField } from "@/components/ui/DurationField";
import { Switch } from "@/components/ui/Switch";
import type { WeeklyHours } from "@/lib/availability";
import type { NegotiationRules } from "@/lib/negotiation/rules";

const APPROVALS: [NegotiationRules["approval"], string, string][] = [
  ["always", "Jeden Termin erst freigeben", "Der Kunde erfährt im Chat, dass es eine Anfrage ist. Du bekommst eine E-Mail und entscheidest."],
  ["outside", "Nur zusätzliche Zeiten freigeben", "Deine normalen freien Zeiten bucht der Assistent sofort."],
  ["never", "Alles sofort buchen", "Nur zusätzliche Zeiten am Samstag und Sonntag gibst du noch frei."],
];

/** Regeln, nach denen der KI-Assistent andere Zeiten aushandelt. Ausgeschaltet bleiben sie im Formular, damit sie nicht verloren gehen. */
export function AssistantFields({ rules, unused }: { rules: NegotiationRules; /** Der ganze Abschnitt ist gerade ausgeblendet */ unused: boolean }) {
  const [negotiates, setNegotiates] = useState(rules.enabled);
  const [hours, setHours] = useState<WeeklyHours>(rules.hours);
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
        <input type="hidden" name="neg_hours" value={JSON.stringify(hours)} />
        <fieldset>
          <legend className="label">Mögliche Uhrzeiten</legend>
          <p className="hint">Zusätzlich zu deinen normalen freien Zeiten. Für eine Mittagspause legst du mit dem Plus zwei Zeiten an einem Tag an.</p>
          {negotiates && !unused && <WeekEditor weekly={hours} onChange={setHours} closed="nur normale Zeiten" />}
        </fieldset>
        <DurationField name="neg_minNoticeMin" label="Kürzester Vorlauf" value={rules.minNoticeMin} max={60 * 24 * 30} suffix="vorher" />
        <fieldset>
          <legend className="label">Freigabe</legend>
          <div className="grid gap-2">
            {APPROVALS.map(([value, label, hint]) => (
              <label key={value} className="choice">
                <input type="radio" name="neg_approval" value={value} defaultChecked={rules.approval === value} className="mt-0.5" />
                <span>
                  <span className="block font-semibold">{label}</span>
                  <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted">{hint}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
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
