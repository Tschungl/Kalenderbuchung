/**
 * Was der Gastgeber zu einem Meeting-Typ schreibt, in der zweiten Sprache. Gespeichert ist zu jedem Text seine
 * Übersetzung. Ändert sich der Text, passt sie nicht mehr dazu, und Kunden sehen bis zur nächsten Übersetzung das Original.
 *
 * Kunden lesen überall ihre Sprache, auch im gemeinsamen Kalendereintrag. Im Dashboard und in Mails an Gastgeber steht
 * das Original, und so wird auch gespeichert, was Kunden antworten. Übersetzt wird in src/lib/translate.ts.
 */
import type { Language } from "@prisma/client";
import type { FollowUp } from "@/lib/followUp";
import type { IntakeConfig } from "@/lib/intake";
import type { Voice } from "@/lib/texts/voice";

export type Translation = {
  /** Beim Speichern übersetzt die KI, was fehlt. null = noch nicht entschieden */
  auto: boolean | null;
  /** Sprache der Übersetzung, nicht des Originals */
  language: Language;
  /** Original → Übersetzung */
  texts: Record<string, string>;
};

export const NO_TRANSLATION: Translation = { auto: null, language: "EN", texts: {} };

/** Gespeicherte Übersetzung. Geprüft ist sie seit dem Speichern, siehe src/lib/eventTypeForm.ts. */
export const readTranslation = (value: unknown): Translation => (value ? (value as Translation) : NO_TRANSLATION);

/** Browser verschicken Zeilenumbrüche anders, als sie im Feld stehen */
export const textKey = (text: string) => text.replaceAll("\r\n", "\n").trim();

const translated = (texts: Record<string, string>, text: string) => {
  const key = textKey(text);
  return Object.hasOwn(texts, key) ? texts[key] : undefined;
};

type Translated = { translation?: unknown };

/** Liefert zu einem Text des Gastgebers die Fassung für den Kunden. Fehlt sie, bleibt es beim Original. */
export function translator({ translation }: Translated, voice: Voice | Language): (text: string) => string {
  const { language, texts } = readTranslation(translation);
  if ((voice === "EN") !== (language === "EN")) return (text) => text;
  return (text) => translated(texts, text) || text;
}

type Shown = Translated & { title?: string; description?: string | null; customerNote?: string | null };

/** Der Meeting-Typ mit Titel, Beschreibung und Hinweisen in der Sprache des Kunden, nur zum Anzeigen */
export function inLanguage<T extends Shown>(et: T, voice: Voice | Language): T {
  const t = translator(et, voice);
  const own: Shown = {};
  for (const field of ["title", "description", "customerNote"] as const) if (et[field]) own[field] = t(et[field]);
  return { ...et, ...own };
}

type Source = { title: string; description?: string | null; customerNote?: string | null; intake: IntakeConfig; followUp: FollowUp };

/** Alle Texte, die Kunden lesen, jeder nur einmal. `all`: auch ausgeschaltete, damit ihre Übersetzung nicht verloren geht */
export function customerTexts({ title, description, customerNote, intake, followUp }: Source, { all = false } = {}): string[] {
  const asks = all || intake.enabled;
  const chat = all || (asks && intake.mode === "chat");
  const texts = [
    title,
    description,
    chat && intake.intro,
    ...(asks ? intake.questions.flatMap((q) => [q.text, ...q.options]) : []),
    customerNote,
    ...(all || followUp.enabled ? [followUp.subject, followUp.text, followUp.linkLabel] : []),
  ];
  // Ohne Buchstaben gibt es nichts zu übersetzen
  return [...new Set(texts.flatMap((text) => (text && /\p{L}/u.test(text) ? [textKey(text)] : [])))];
}

/** Texte, zu denen noch keine Übersetzung da ist */
export const untranslated = (texts: string[], translation: Translation) => texts.filter((text) => !translated(translation.texts, text));

/** Nur was zu diesen Texten gehört und ausgefüllt ist */
export const onlyFor = (texts: string[], from: Record<string, string>) =>
  Object.fromEntries(texts.flatMap((text) => (translated(from, text) ? [[text, translated(from, text)!]] : [])));
