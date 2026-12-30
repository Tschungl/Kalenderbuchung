"use client";

import { useState } from "react";
import { useT } from "@/components/TeamLanguage";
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
  const t = useT();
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
        label={t("Eigene Fragen stellen", "Ask your own questions")}
        hint={t("Die Antworten stehen im Kalender, in deiner E-Mail und in der Übersicht. Ohne Antwort auf Pflichtfragen ist keine Buchung möglich.", "The answers appear in the calendar, in your email and in the overview. Booking is not possible until the required questions are answered.")}
        checked={enabled}
        onChange={(e) => onChange({ enabled: e.target.checked, questions: questions.length ? questions : [newQuestion([])] })}
      />
      <div hidden={!enabled} className="space-y-5">
        <IntakeEditor questions={questions} onChange={(next) => onChange({ questions: next })} />
        <fieldset hidden={onlyForm}>
          <legend className="label">{t("Wo werden die Fragen gestellt?", "Where are the questions asked?")}</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {choice("form", t("Im Formular", "In the form"), t("Kunden füllen sie zusammen mit Name und E-Mail aus.", "Customers fill them in together with their name and email."))}
            {choice("chat", t("Im Chat", "In the chat"), t("Der KI-Assistent klärt sie im Gespräch und bucht danach.", "The AI assistant clarifies them in a conversation and then books."))}
          </div>
          {mode === "chat" && !assistantReady && (
            <p className="hint">{t("Der Assistent ist auf diesem Server noch nicht eingerichtet. Bis dahin stehen die Fragen im Formular.", "The assistant has not been set up on this server yet. Until then, the questions appear in the form.")}</p>
          )}
        </fieldset>
        <div hidden={onlyForm || mode !== "chat"}>
          <label className="label" htmlFor="intake_intro">
            {t("Einleitung über dem Chat ", "Introduction above the chat ")}<span className="font-normal text-muted">{t("(optional)", "(optional)")}</span>
          </label>
          <input
            className="input"
            id="intake_intro"
            name="intake_intro"
            maxLength={500}
            defaultValue={intake.intro}
            placeholder={t("z.B. Damit unser Gespräch gut vorbereitet ist, klären wir vorab ein paar Punkte.", "e.g. So that our meeting is well prepared, let’s clarify a few points beforehand.")}
          />
        </div>
      </div>
    </>
  );
}
