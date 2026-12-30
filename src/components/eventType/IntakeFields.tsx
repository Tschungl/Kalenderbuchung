"use client";

import { useState } from "react";
import { Switch } from "@/components/ui/Switch";
import type { IntakeConfig, IntakeQuestion } from "@/lib/intake";
import { IntakeEditor, newQuestion } from "./IntakeEditor";

/** Eigene Fragen an den Kunden. Ausgeschaltet bleiben sie im Formular, damit sie nicht verloren gehen. */
export function IntakeFields({
  intake,
  enabled,
  questions,
  onChange,
  assistantReady,
  onlyForm,
}: {
  intake: IntakeConfig;
  enabled: boolean;
  questions: IntakeQuestion[];
  onChange: (change: { enabled?: boolean; questions?: IntakeQuestion[] }) => void;
  assistantReady: boolean;
  /** Im Chat lassen sich die Fragen hier nicht stellen */
  onlyForm: boolean;
}) {
  const [mode, setMode] = useState(intake.mode);
  const choice = (value: IntakeConfig["mode"], label: string, hint: string) => (
    <label className="choice">
      <input type="radio" name="intake_mode" value={value} checked={mode === value} onChange={() => setMode(value)} className="mt-0.5" />
      <span>
        <span className="block font-semibold">{label}</span>
        <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted">{hint}</span>
      </span>
    </label>
  );
  return (
    <>
      <Switch
        name="intake_enabled"
        label="Eigene Fragen stellen"
        hint="Die Antworten stehen im Kalender, in deiner E-Mail und in der Übersicht. Ohne Antwort auf Pflichtfragen ist keine Buchung möglich."
        checked={enabled}
        onChange={(e) => onChange({ enabled: e.target.checked, questions: questions.length ? questions : [newQuestion([])] })}
      />
      <div hidden={!enabled} className="space-y-5">
        <IntakeEditor questions={questions} onChange={(next) => onChange({ questions: next })} />
        <fieldset hidden={onlyForm}>
          <legend className="label">Wo werden die Fragen gestellt?</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {choice("form", "Im Formular", "Kunden füllen sie zusammen mit Name und E-Mail aus.")}
            {choice("chat", "Im Chat", "Der KI-Assistent klärt sie im Gespräch und bucht danach.")}
          </div>
          {mode === "chat" && !assistantReady && (
            <p className="hint">Der Assistent ist auf diesem Server noch nicht eingerichtet. Bis dahin stehen die Fragen im Formular.</p>
          )}
        </fieldset>
        <div hidden={onlyForm || mode !== "chat"}>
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
    </>
  );
}
