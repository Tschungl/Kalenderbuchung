"use client";

import { useT } from "@/components/TeamLanguage";
import { Icon } from "@/components/ui/Icon";
import { Select } from "@/components/ui/Select";
import type { IntakeQuestion } from "@/lib/intake";
import { MAX_OPTIONS, MAX_QUESTIONS, QUESTION_KINDS, hasOptions, type QuestionKind } from "@/lib/questionKinds";
import { both, type Both } from "@/lib/texts/team";

const PLACEHOLDER: Partial<Record<QuestionKind, Both>> = {
  phone: both("z.B. Unter welcher Nummer erreichen wir Sie?", "e.g. What number can we reach you on?"),
  select: both("z.B. Worum geht es?", "e.g. What is it about?"),
  multi: both("z.B. Welche Themen sind wichtig?", "e.g. Which topics are important?"),
  checkbox: both("z.B. Ich habe die Teilnahmebedingungen gelesen", "e.g. I have read the terms and conditions"),
  participant: both("z.B. Wer aus der IT nimmt teil?", "e.g. Who from IT is taking part?"),
};

/** Eine Zeile pro Möglichkeit. Beim Tippen bleiben leere Zeilen stehen, gespeichert werden sie nicht. */
const cleaned = (questions: IntakeQuestion[]) =>
  questions
    .filter((q) => q.text.trim())
    .map((q) => ({ ...q, options: hasOptions(q.kind) ? [...new Set(q.options.map((o) => o.trim()).filter(Boolean))] : [] }));

/** Fragen an den Kunden zusammenstellen. Die Liste geht als JSON in einem versteckten Feld mit. */
export function IntakeEditor({ questions, onChange }: { questions: IntakeQuestion[]; onChange: (questions: IntakeQuestion[]) => void }) {
  const t = useT();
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
                aria-label={t(`Frage ${i + 1}`, `Question ${i + 1}`)}
                placeholder={t(PLACEHOLDER[q.kind] ?? both("z.B. Was möchten Sie besprechen?", "e.g. What would you like to discuss?"))}
                maxLength={300}
                value={q.text}
                onChange={(e) => update(i, { text: e.target.value })}
              />
              <button type="button" className="btn-icon shrink-0" aria-label={t(`Frage ${i + 1} nach oben`, `Move question ${i + 1} up`)} title={t("Nach oben", "Move up")} disabled={i === 0} onClick={() => move(i, i - 1)}>
                <Icon name="down" className="h-4 w-4 rotate-180" />
              </button>
              <button type="button" className="btn-icon shrink-0" aria-label={t(`Frage ${i + 1} entfernen`, `Remove question ${i + 1}`)} title={t("Entfernen", "Remove")} onClick={() => onChange(questions.filter((_, j) => j !== i))}>
                <Icon name="close" className="h-4 w-4" />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
              <Select className="w-64" aria-label={t(`Art der Frage ${i + 1}`, `Type of question ${i + 1}`)} value={q.kind} onChange={(e) => update(i, { kind: e.target.value as QuestionKind })}>
                {Object.entries(QUESTION_KINDS).map(([kind, label]) => <option key={kind} value={kind}>{t(label)}</option>)}
              </Select>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={q.required} onChange={(e) => update(i, { required: e.target.checked })} />{t(" Pflicht", " Required")}
              </label>
            </div>
            {hasOptions(q.kind) && (
              <div>
                <label className="label" htmlFor={`optionen-${q.id}`}>{t("Möglichkeiten, eine pro Zeile", "Options, one per line")}</label>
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
          {questions.length ? t("Weitere Frage", "Another question") : t("Frage hinzufügen", "Add question")}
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
