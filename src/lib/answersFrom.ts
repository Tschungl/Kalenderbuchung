import type { AnswerInputs, IntakeQuestion } from "@/lib/intake";

/** So heißt das Feld einer eigenen Frage im Formular */
export const fieldName = (q: { id: string }) => `frage_${q.id}`;

/** Liest die Antworten auf eigene Fragen so aus einem Formular, wie die Schnittstelle sie erwartet. Leere fehlen. */
export function answersFrom(form: FormData, questions: IntakeQuestion[]): AnswerInputs {
  const answers: AnswerInputs = {};
  for (const q of questions) {
    const name = fieldName(q);
    const text = String(form.get(name) ?? "").trim();
    if (q.kind === "checkbox") answers[q.id] = form.has(name);
    else if (q.kind === "multi") answers[q.id] = form.getAll(name).map(String);
    else if (q.kind === "participant") {
      const person = String(form.get(`${name}_name`) ?? "").trim();
      if (text) answers[q.id] = person ? { email: text, name: person } : { email: text };
    } else if (text) answers[q.id] = text;
  }
  return answers;
}
