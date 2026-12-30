/**
 * Fragen an den Kunden vor der Buchung. Der Gastgeber legt sie pro Meeting-Typ fest. Gestellt werden sie im
 * Buchungsformular oder im Chat mit dem KI-Assistenten. Ob alle Pflichtfragen beantwortet sind und die
 * Antworten passen, prüft in beiden Fällen der Server.
 */
import { z } from "zod";
import { isPhone } from "@/lib/phone";
import { MAX_OPTIONS, MAX_QUESTIONS, QUESTION_KINDS, hasOptions, type QuestionKind } from "@/lib/questionKinds";
import { CustomerError, type ErrorText } from "@/lib/texts/errors";
import type { Voice } from "@/lib/texts/voice";
import { translator } from "@/lib/translation";

export const IntakeQuestionSchema = z.object({
  id: z.string().regex(/^[a-z0-9_-]{1,40}$/),
  /** z.B. "Wer aus der IT nimmt teil?" */
  text: z.string().trim().min(1).max(300),
  kind: z.enum(Object.keys(QUESTION_KINDS) as [QuestionKind, ...QuestionKind[]]).default("text"),
  required: z.boolean().default(true),
  /** Möglichkeiten zum Auswählen, nur bei select und multi */
  options: z.array(z.string().trim().min(1).max(200)).max(MAX_OPTIONS).default([]),
});

export const IntakeConfigSchema = z
  .object({
    enabled: z.boolean().default(false),
    mode: z.enum(["form", "chat"]).optional(),
    /** Kurzer Einleitungstext über dem Chat */
    intro: z.string().max(500).default(""),
    questions: z.array(IntakeQuestionSchema).max(MAX_QUESTIONS).default([]),
  })
  // Bevor es die Auswahl gab, liefen eingeschaltete Fragen immer über den Chat
  .transform((config) => ({ ...config, mode: config.mode ?? (config.enabled ? "chat" : "form") }));

export type IntakeQuestion = z.infer<typeof IntakeQuestionSchema>;
/** Eine Frage, wie der Kunde sie liest. `labels` sind die Möglichkeiten in seiner Sprache, verschickt werden die aus `options`. */
export type ShownQuestion = IntakeQuestion & { labels?: string[] };
export type IntakeConfig = z.infer<typeof IntakeConfigSchema>;
export type IntakeAnswer = { questionId: string; question: string; answer: string };
export type Participant = { name?: string; email: string; questionId?: string };

export const DEFAULT_INTAKE: IntakeConfig = IntakeConfigSchema.parse({});

export function parseIntake(value: unknown): IntakeConfig {
  const parsed = IntakeConfigSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : DEFAULT_INTAKE;
}

/** Aktiv heißt: eingeschaltet und mindestens eine Frage hinterlegt. */
export function intakeActive(config: IntakeConfig) {
  return config.enabled && config.questions.length > 0;
}

/** Fragen, die vor der Buchung wirklich gestellt werden (Json-Feld eines Meeting-Typs) */
export function askedQuestions(value: unknown): IntakeQuestion[] {
  const config = parseIntake(value);
  return intakeActive(config) ? config.questions : [];
}

/** Wo die Fragen gestellt werden. Ist der Assistent nicht eingerichtet, stehen sie im Formular. */
export function intakePlace(config: IntakeConfig, assistantReady: boolean): "form" | "chat" | null {
  if (!intakeActive(config)) return null;
  return config.mode === "chat" && assistantReady ? "chat" : "form";
}

/** Prüft eine Antwort und bringt sie in die Form, in der sie gespeichert wird. Leer = nicht beantwortet. `t` übersetzt für Meldungen. */
export function checkAnswer(q: IntakeQuestion, input: unknown, t = (text: string) => text): { answer: string } | { problem: ErrorText } {
  if (q.kind === "checkbox") return { answer: input === true || /^(ja|yes|true)\b/i.test(String(input ?? "")) ? "Ja" : q.required ? "" : "Nein" };
  const values = (Array.isArray(input) ? input : [input ?? ""]).map((v) => String(v).trim()).filter(Boolean);
  if (!values.length) return { answer: "" };
  if (hasOptions(q.kind)) {
    const find = (value: string) => q.options.find((o) => o.toLowerCase() === value.toLowerCase());
    // Der Assistent schickt mehrere Antworten als einen Text
    const picked = q.kind === "multi" && !values.every(find) ? values.flatMap((v) => v.split(/[;,\n]/)).map((v) => v.trim()).filter(Boolean) : values;
    if (!picked.every(find) || (q.kind === "select" && picked.length > 1)) {
      return { problem: (tx) => (q.kind === "multi" ? tx.onlyFrom : tx.onlyOneOf)(q.options.map(t)) };
    }
    const chosen = new Set(picked.map(find));
    return { answer: q.options.filter((o) => chosen.has(o)).join(", ") };
  }
  const text = values.join(", ");
  if (q.kind === "phone") return isPhone(text) ? { answer: text } : { problem: (tx) => tx.phoneIncomplete };
  const max = q.kind === "long" ? 2000 : 500;
  if (text.length > max) return { problem: (tx) => tx.tooLong(max) };
  return { answer: q.kind === "long" ? text : text.replace(/\s+/g, " ") };
}

/** Antworten aus dem Buchungsformular oder der REST-API. Bei `participant` ist es eine Person mit E-Mail. */
export type AnswerInputs = Record<string, string | boolean | string[] | { name?: string; email: string }>;

/** Prüft alle Antworten auf einmal. Passt etwas nicht, erfährt es der Kunde über einen `CustomerError`, mit den Fragen in der Fassung von `t`. */
export function collectAnswers(config: IntakeConfig, input: AnswerInputs, t = (text: string) => text): { answers: IntakeAnswer[]; participants: Participant[] } {
  const answers: IntakeAnswer[] = [];
  const participants: Participant[] = [];
  const wrong = (q: IntakeQuestion, problem: ErrorText) => new CustomerError((tx) => tx.aboutQuestion(t(q.text), problem(tx)));
  for (const q of config.questions) {
    const value = Object.hasOwn(input, q.id) ? input[q.id] : undefined;
    if (typeof value === "object" && !Array.isArray(value)) {
      if (q.kind !== "participant") throw wrong(q, (tx) => tx.textExpected);
      participants.push({ ...value, email: value.email.toLowerCase(), questionId: q.id });
    } else if (q.kind === "participant") {
      if (value) throw wrong(q, (tx) => tx.personExpected);
    } else {
      const checked = checkAnswer(q, value, t);
      if ("problem" in checked) throw wrong(q, checked.problem);
      if (checked.answer) answers.push({ questionId: q.id, question: q.text, answer: checked.answer });
    }
  }
  const missing = missingIntake(config, answers, participants);
  if (missing.length) throw new CustomerError((tx) => tx.unanswered(missing.map((q) => t(q.text))));
  return { answers, participants };
}

/** Welche Pflichtfragen fehlen noch? */
export function missingIntake(config: IntakeConfig, answers: IntakeAnswer[], participants: Participant[]): IntakeQuestion[] {
  return config.questions.filter((q) => {
    if (!q.required) return false;
    if (q.kind === "participant") return !participants.some((p) => p.questionId === q.id);
    return !answers.some((a) => a.questionId === q.id && a.answer.trim());
  });
}

/** So stehen die Antworten an der Buchung: in der Reihenfolge der Fragen, eingeladene Personen mit Name und Adresse. */
export function storedAnswers(config: IntakeConfig, answers: IntakeAnswer[], participants: Participant[]): IntakeAnswer[] {
  return config.questions.flatMap((q) => {
    const answer = answers.find((x) => x.questionId === q.id)?.answer;
    const people = participants.filter((p) => p.questionId === q.id).map((p) => (p.name ? `${p.name} <${p.email}>` : p.email));
    const value = [answer, people.join(", ")].filter(Boolean).join(" · ");
    return value ? [{ questionId: q.id, question: q.text, answer: value }] : [];
  });
}

type Asking = { intake: unknown; translation?: unknown };

/** Die Fragen in der Sprache des Kunden */
export function questionsIn(et: Asking, voice: Voice): ShownQuestion[] {
  const t = translator(et, voice);
  return parseIntake(et.intake).questions.map((q) => ({ ...q, text: t(q.text), labels: q.options.map(t) }));
}

/** Fragen und ausgewählte Möglichkeiten in der Sprache des Kunden. Was er selbst geschrieben hat, bleibt, wie es ist. */
export function answersIn(et: Asking, answers: IntakeAnswer[], voice: Voice): IntakeAnswer[] {
  const t = translator(et, voice);
  const { questions } = parseIntake(et.intake);
  return answers.map((a) => {
    const options = questions.find((q) => q.id === a.questionId && hasOptions(q.kind))?.options;
    return { ...a, question: t(a.question), answer: (options && pickedFrom(options, a.answer)?.map(t).join(", ")) || a.answer };
  });
}

/** Zerlegt eine gespeicherte Auswahl wieder. In den Möglichkeiten selbst können Kommas stehen. null = passt nicht mehr dazu */
function pickedFrom(options: string[], answer: string): string[] | null {
  if (options.includes(answer)) return [answer];
  for (const [i, option] of options.entries()) {
    const rest = answer.startsWith(`${option}, `) && pickedFrom(options.slice(i + 1), answer.slice(option.length + 2));
    if (rest) return [option, ...rest];
  }
  return null;
}

/** Gespeicherte Antworten einer Buchung (Json-Feld) */
export const readAnswers = (value: unknown) => (Array.isArray(value) ? (value as IntakeAnswer[]) : []);

/** Telefonnummer aus den Antworten, falls der Meeting-Typ danach fragt */
export function phoneAnswer(config: unknown, answers: IntakeAnswer[] = []) {
  const question = parseIntake(config).questions.find((q) => q.kind === "phone");
  return answers.find((a) => a.questionId === question?.id)?.answer;
}

/** Was außer der Telefonnummer geantwortet wurde. Sie steht schon bei den Angaben zur Person. */
export const answersBesides = (phone: string | null | undefined, answers: IntakeAnswer[]) => answers.filter((a) => a.answer !== phone);

/** Eine Zeile pro Antwort, für Kalender und Freigabe-Mails */
export const answerLines = (answers: IntakeAnswer[]) => answers.map((a) => `${a.question}${/[?:!.]$/.test(a.question) ? "" : ":"} ${a.answer}`);
