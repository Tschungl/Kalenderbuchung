import type { Language } from "@prisma/client";
import type { Lang, Locale } from "./voice";

/**
 * Texte für das Team: Dashboard, Anmeldung und Mails an Gastgeber. Sie stehen dort, wo sie gebraucht werden, immer auf
 * Deutsch und Englisch nebeneinander: `t("Speichern", "Save")`. So kann keine Übersetzung fehlen.
 * Texte für Kunden stehen in page.ts, mail.ts und errors.ts.
 */
export type Both = { de: string; en: string };

/** Für Texte, die entstehen, bevor feststeht, wer sie liest: Listen, Fehler, Einträge im Protokoll */
export const both = (de: string, en: string): Both => ({ de, en });

/** Wählt die Fassung in der Sprache der Person, die gerade liest. Auf dem Server kommt sie von `getT`, im Browser von `useT`. */
export type T = {
  (de: string, en: string): string;
  (text: Both): string;
  (text: Both | undefined): string | undefined;
  language: Language;
  lang: Lang;
  /** Schreibweise von Datum und Zahlen */
  locale: Locale;
};

function translator(language: Language): T {
  const german = language === "DE";
  const pick = (de: string | Both | undefined, en?: string) => (typeof de === "string" ? (german ? de : en!) : german ? de?.de : de?.en) as string;
  return Object.assign(pick, { language, lang: german ? ("de" as const) : ("en" as const), locale: german ? ("de-DE" as const) : ("en-GB" as const) });
}

const TRANSLATORS: Record<Language, T> = { DE: translator("DE"), EN: translator("EN") };

export const teamTexts = (language: Language) => TRANSLATORS[language];
