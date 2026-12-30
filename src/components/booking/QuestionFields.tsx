"use client";

import { useState } from "react";
import { Select } from "@/components/ui/Select";
import { fieldName } from "@/lib/answersFrom";
import type { ShownQuestion } from "@/lib/intake";
import { useTexts } from "./VoiceProvider";

/** Eigene Fragen des Gastgebers im Buchungsformular */
export function QuestionFields({ questions }: { questions: ShownQuestion[] }) {
  return questions.map((q) => <QuestionField key={q.id} question={q} />);
}

/** Bis dahin stehen Möglichkeiten einzeln zum Anklicken, darüber und bei freiwilligen Fragen kommt eine Auswahlliste */
const MAX_VISIBLE = 6;

function QuestionField({ question: q }: { question: ShownQuestion }) {
  const tx = useTexts();
  const name = fieldName(q);
  const text = (
    <>
      {q.text}
      {!q.required && <span className="font-normal text-muted"> {tx.optional}</span>}
    </>
  );
  if (q.kind === "checkbox") {
    return (
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" name={name} required={q.required} className="mt-0.5" />
        <span>{text}</span>
      </label>
    );
  }
  if (q.kind === "multi" || (q.kind === "select" && q.required && q.options.length <= MAX_VISIBLE)) return <Options question={q} name={name} legend={text} />;
  if (q.kind === "participant") {
    return (
      <fieldset>
        <legend className="label">{text}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          <input className="input" name={`${name}_name`} aria-label={`${tx.name}: ${q.text}`} placeholder={tx.name} maxLength={120} required={q.required} />
          <input className="input" name={name} type="email" aria-label={`${tx.email}: ${q.text}`} placeholder={tx.email} required={q.required} />
        </div>
        <p className="hint">{tx.participantNote}</p>
      </fieldset>
    );
  }
  const field = { id: name, name, required: q.required };
  return (
    <div>
      <label className="label" htmlFor={name}>{text}</label>
      {q.kind === "select" ? (
        <Select {...field} defaultValue="">
          <option value="" disabled={q.required}>{tx.pleaseChoose}</option>
          {q.options.map((o, i) => <option key={o} value={o}>{q.labels?.[i] ?? o}</option>)}
        </Select>
      ) : q.kind === "long" ? (
        <textarea {...field} className="input" rows={3} maxLength={2000} />
      ) : q.kind === "phone" ? (
        <input {...field} className="input" type="tel" autoComplete="tel" pattern="\+?[0-9 \(\)\/.\-]{5,30}" title={tx.phoneExample} />
      ) : (
        <input {...field} className="input" maxLength={500} />
      )}
    </div>
  );
}

function Options({ question: q, name, legend }: { question: ShownQuestion; name: string; legend: React.ReactNode }) {
  const [picked, setPicked] = useState(0);
  const multi = q.kind === "multi";
  return (
    <fieldset>
      <legend className="label">{legend}</legend>
      <div className="space-y-2">
        {q.options.map((o, i) => (
          <label key={o} className="choice items-center py-2">
            <input
              type={multi ? "checkbox" : "radio"}
              name={name}
              value={o}
              // Eine Gruppe von Kästchen kennt kein „Pflicht“. Solange nichts gewählt ist, gilt es für jedes einzelne.
              required={q.required && (!multi || picked === 0)}
              onChange={(e) => setPicked((n) => n + (e.target.checked ? 1 : -1))}
            />
            <span>{q.labels?.[i] ?? o}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
