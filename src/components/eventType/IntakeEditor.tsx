"use client";

import { Icon } from "@/components/ui/Icon";
import { Select } from "@/components/ui/Select";
import type { IntakeQuestion } from "@/lib/intake";
import { MAX_OPTIONS, MAX_QUESTIONS, QUESTION_KINDS, hasOptions, type QuestionKind } from "@/lib/questionKinds";

const PLACEHOLDER: Partial<Record<QuestionKind, string>> = {
  phone: "z.B. Unter welcher Nummer erreichen wir Sie?",
  select: "z.B. Worum geht es?",
  multi: "z.B. Welche Themen sind wichtig?",
  checkbox: "z.B. Ich habe die Teilnahmebedingungen gelesen",
  participant: "z.B. Wer aus der IT nimmt teil?",
};

/** Eine Zeile pro Möglichkeit. Beim Tippen bleiben leere Zeilen stehen, gespeichert werden sie nicht. */
const cleaned = (questions: IntakeQuestion[]) =>
  questions
    .filter((q) => q.text.trim())
    .map((q) => ({ ...q, options: hasOptions(q.kind) ? [...new Set(q.options.map((o) => o.trim()).filter(Boolean))] : [] }));

/** Fragen an den Kunden zusammenstellen. Die Liste geht als JSON in einem versteckten Feld mit. */
export function IntakeEditor({ questions, onChange }: { questions: IntakeQuestion[]; onChange: (questions: IntakeQuestion[]) => void }) {
  const update = (i: number, patch: Partial<IntakeQuestion>) => onChange(questions.map((q, j) => (j === i ? { ...q, ...patch } : q)));
  const move = (from: number, to: number) => {
    const next = [...questions];
    next.splice(to, 0, ...next.splice(from, 1));
    onChange(next);
  };

  return (
    <div>
      <input type="hidden" name="intake_questions" value={JSON.stringify(cleaned(questions))} />
      <ol className="space-y-3">
        {questions.map((q, i) => (
          <li key={q.id} className="space-y-3 rounded-xl border border-line p-3">
            <div className="flex items-center gap-1">
              <input
                className="input"
                aria-label={`Frage ${i + 1}`}
                placeholder={PLACEHOLDER[q.kind] ?? "z.B. Was möchten Sie besprechen?"}
                maxLength={300}
                value={q.text}
                onChange={(e) => update(i, { text: e.target.value })}
              />
              <button type="button" className="btn-icon shrink-0" aria-label={`Frage ${i + 1} nach oben`} title="Nach oben" disabled={i === 0} onClick={() => move(i, i - 1)}>
                <Icon name="down" className="h-4 w-4 rotate-180" />
              </button>
              <button type="button" className="btn-icon shrink-0" aria-label={`Frage ${i + 1} entfernen`} title="Entfernen" onClick={() => onChange(questions.filter((_, j) => j !== i))}>
                <Icon name="close" className="h-4 w-4" />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
              <Select className="w-64" aria-label={`Art der Frage ${i + 1}`} value={q.kind} onChange={(e) => update(i, { kind: e.target.value as QuestionKind })}>
                {Object.entries(QUESTION_KINDS).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
              </Select>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={q.required} onChange={(e) => update(i, { required: e.target.checked })} /> Pflicht
              </label>
            </div>
            {hasOptions(q.kind) && (
              <div>
                <label className="label" htmlFor={`optionen-${q.id}`}>Möglichkeiten, eine pro Zeile</label>
                <textarea
                  className="input"
                  id={`optionen-${q.id}`}
                  rows={Math.min(8, Math.max(3, q.options.length + 1))}
                  value={q.options.join("\n")}
                  onChange={(e) => update(i, { options: e.target.value.split("\n").slice(0, MAX_OPTIONS) })}
                />
              </div>
            )}
          </li>
        ))}
      </ol>
      {questions.length < MAX_QUESTIONS && (
        <button type="button" className="btn-secondary btn-sm mt-3" onClick={() => onChange([...questions, newQuestion(questions)])}>
          <Icon name="plus" className="h-4 w-4" />
          {questions.length ? "Weitere Frage" : "Frage hinzufügen"}
        </button>
      )}
    </div>
  );
}

export function newQuestion(others: IntakeQuestion[], values: Partial<IntakeQuestion> = {}): IntakeQuestion {
  let n = others.length + 1;
  while (others.some((q) => q.id === `q${n}`)) n++;
  return { id: `q${n}`, text: "", kind: "text", required: true, options: [], ...values };
}
