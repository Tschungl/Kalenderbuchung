"use client";

import { useState } from "react";
import { useT } from "@/components/TeamLanguage";
import { WeekEditor } from "@/components/dashboard/WeekEditor";
import { DurationField } from "@/components/ui/DurationField";
import { Switch } from "@/components/ui/Switch";
import type { WeeklyHours } from "@/lib/availability";
import type { NegotiationRules } from "@/lib/negotiation/rules";
import { both, type Both } from "@/lib/texts/team";

const APPROVALS: [NegotiationRules["approval"], Both, Both][] = [
  ["always", both("Jeden Termin erst freigeben", "Approve every appointment first"), both("Der Kunde erfährt im Chat, dass es eine Anfrage ist. Du bekommst eine E-Mail und entscheidest.", "The customer is told in the chat that it is a request. You receive an email and decide.")],
  ["outside", both("Nur zusätzliche Zeiten freigeben", "Only approve additional times"), both("Deine normalen freien Zeiten bucht der Assistent sofort.", "The assistant books your normal free times immediately.")],
  ["never", both("Alles sofort buchen", "Book everything immediately"), both("Nur zusätzliche Zeiten am Samstag und Sonntag gibst du noch frei.", "You only need to approve additional times on Saturdays and Sundays.")],
];

/** Regeln, nach denen der KI-Assistent andere Zeiten aushandelt. Ausgeschaltet bleiben sie im Formular, damit sie nicht verloren gehen. */
export function AssistantFields({ rules, unused }: { rules: NegotiationRules; /** Der ganze Abschnitt ist gerade ausgeblendet */ unused: boolean }) {
  const t = useT();
  const [negotiates, setNegotiates] = useState(rules.enabled);
  const [hours, setHours] = useState<WeeklyHours>(rules.hours);
  return (
    <>
      <Switch
        name="neg_enabled"
        label={t("Andere Zeiten aushandeln", "Negotiate other times")}
        hint={t("Passt keine freie Zeit, sucht der KI-Assistent im Chat eine Alternative in dem Rahmen, den du hier festlegst.", "If no free time suits, the AI assistant looks for an alternative in the chat, within the limits you set here.")}
        checked={negotiates}
        onChange={(e) => setNegotiates(e.target.checked)}
      />
      <div hidden={!negotiates} className="space-y-5">
        <input type="hidden" name="neg_hours" value={JSON.stringify(hours)} />
        <fieldset>
          <legend className="label">{t("Mögliche Uhrzeiten", "Possible times")}</legend>
          <p className="hint">{t("Zusätzlich zu deinen normalen freien Zeiten. Für eine Mittagspause legst du mit dem Plus zwei Zeiten an einem Tag an.", "In addition to your normal free times. For a lunch break, use the plus to add two time slots on one day.")}</p>
          {negotiates && !unused && <WeekEditor weekly={hours} onChange={setHours} closed={t("nur normale Zeiten", "normal times only")} />}
        </fieldset>
        <DurationField name="neg_minNoticeMin" label={t("Kürzester Vorlauf", "Shortest notice")} value={rules.minNoticeMin} max={60 * 24 * 30} suffix={t("vorher", "before")} />
        <fieldset>
          <legend className="label">{t("Freigabe", "Approval")}</legend>
          <div className="grid gap-2">
            {APPROVALS.map(([value, label, hint]) => (
              <label key={value} className="choice">
                <input type="radio" name="neg_approval" value={value} defaultChecked={rules.approval === value} className="mt-0.5" />
                <span>
                  <span className="block font-semibold">{t(label)}</span>
                  <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted">{t(hint)}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <label className="label" htmlFor="neg_instructions">
            {t("Hinweise für den Assistenten ", "Notes for the assistant ")}<span className="font-normal text-muted">{t("(optional)", "(optional)")}</span>
          </label>
          <textarea
            className="input"
            rows={2}
            id="neg_instructions"
            name="neg_instructions"
            maxLength={2000}
            defaultValue={rules.instructions}
            placeholder={t("z.B. Freitagnachmittags nur im Notfall anbieten.", "e.g. Only offer Friday afternoons in an emergency.")}
          />
        </div>
        <div>
          <label className="label" htmlFor="neg_maxTurns">{t("Nachrichten pro Gespräch", "Messages per conversation")}</label>
          <div className="flex items-center gap-2 text-sm text-soft">
            {t("höchstens", "at most")}
            <input className="input w-20" type="number" min={1} max={50} id="neg_maxTurns" name="neg_maxTurns" defaultValue={rules.maxTurns} />
          </div>
        </div>
      </div>
    </>
  );
}
