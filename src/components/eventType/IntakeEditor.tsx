"use client";

import { useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Select } from "@/components/ui/Select";
import type { IntakeQuestion } from "@/lib/negotiation/intake";

const MAX = 10;

/** Fragen für die KI-Vorabfragen. Die Liste geht als JSON in einem versteckten Feld mit. */
export function IntakeEditor({ initial }: { initial: IntakeQuestion[] }) {
  const [questions, setQuestions] = useState(initial.length ? initial : [blank([])]);
  const update = (i: number, patch: Partial<IntakeQuestion>) => setQuestions((all) => all.map((q, j) => (j === i ? { ...q, ...patch } : q)));

  return (
    <div>
      <p className="label">Was soll geklärt sein?</p>
      <input type="hidden" name="intake_questions" value={JSON.stringify(questions.filter((q) => q.text.trim()))} />
      <ol className="space-y-2">
        {questions.map((q, i) => (
          <li key={q.id} className="space-y-2 rounded-xl border border-line p-3">
            <div className="flex items-center gap-2">
              <input
                className="input"
                aria-label={`Frage ${i + 1}`}
                placeholder="z.B. Wer aus der IT nimmt teil?"
                maxLength={300}
                value={q.text}
                onChange={(e) => update(i, { text: e.target.value })}
              />
              <button type="button" className="btn-icon shrink-0" aria-label={`Frage ${i + 1} entfernen`} title="Entfernen" onClick={() => setQuestions((all) => all.filter((_, j) => j !== i))}>
                <Icon name="close" className="h-4 w-4" />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
              <Select className="w-56" aria-label={`Art der Frage ${i + 1}`} value={q.kind} onChange={(e) => update(i, { kind: e.target.value as IntakeQuestion["kind"] })}>
                <option value="text">Antwort genügt</option>
                <option value="participant">Person mit einladen</option>
              </Select>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={q.required} onChange={(e) => update(i, { required: e.target.checked })} /> Pflicht
              </label>
            </div>
          </li>
        ))}
      </ol>
      {questions.length < MAX && (
        <button type="button" className="btn-secondary btn-sm mt-2" onClick={() => setQuestions((all) => [...all, blank(all)])}>
          <Icon name="plus" className="h-4 w-4" />
          Weitere Frage
        </button>
      )}
      <p className="hint">
        Bei „Person mit einladen“ fragt der Assistent nach Name und E-Mail und schickt der Person die Einladung. Ohne Antwort auf eine
        Pflichtfrage ist keine Buchung möglich.
      </p>
    </div>
  );
}

function blank(others: IntakeQuestion[]): IntakeQuestion {
  let n = others.length + 1;
  while (others.some((q) => q.id === `q${n}`)) n++;
  return { id: `q${n}`, text: "", kind: "text", required: true };
}
