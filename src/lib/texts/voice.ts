import type { Language } from "@prisma/client";
import { both, type Both } from "./team";

/**
 * Wie die App mit Kunden spricht: auf Deutsch mit Sie oder Du, sonst auf Englisch. Die Texte dazu stehen in
 * page.ts (Seiten und Chat), mail.ts und errors.ts. Für das Team gibt es team.ts, dort wählt jede Person die Sprache selbst.
 */
export type Voice = "SIE" | "DU" | "EN";

export const SALUTATIONS = { SIE: both("Sie (förmlich)", "Sie (formal)"), DU: both("Du (persönlich)", "Du (informal)") };

export const LANGUAGES = { DE: both("Deutsch", "German"), EN: both("Englisch", "English") } satisfies Record<Language, Both>;

export const voiceOf = (language: Language, salutation: string): Voice => (language === "EN" ? "EN" : salutation === "DU" ? "DU" : "SIE");

/** Kennung für HTML, Adressen und die REST-API */
export type Lang = "de" | "en";
export const langTag = (language: Language) => language.toLowerCase() as Lang;
export const langOf = (voice: Voice): Lang => (voice === "EN" ? "en" : "de");

/** Schreibweise von Datum und Zahlen */
export type Locale = "de-DE" | "en-GB";

/** Eine Sprachangabe wie „en“, „en-US“ oder „de“. Alles andere ist unbekannt. */
export function readLanguage(tag: unknown): Language | null {
  const [, language] = /^(de|en)(?![a-z])/i.exec(String(tag ?? "").trim()) ?? [];
  return language ? (language.toUpperCase() as Language) : null;
}

/** Welche Sprache der Browser wünscht (Accept-Language). Gibt es sie hier nicht, Englisch. Ohne Angabe, z.B. bei Suchmaschinen, Deutsch. */
export function browserLanguage(accept: string | null | undefined): Language {
  const wanted = (accept ?? "")
    .split(",")
    .map((entry) => {
      const [tag, ...params] = entry.split(";");
      const weight = params.map((p) => /^\s*q=([\d.]+)/i.exec(p)?.[1]).find(Boolean);
      return { tag: tag.trim(), weight: weight === undefined ? 1 : Number(weight) };
    })
    .filter(({ tag, weight }) => tag && tag !== "*" && weight > 0)
    .sort((a, b) => b.weight - a.weight);
  if (!wanted.length) return "DE";
  return wanted.map(({ tag }) => readLanguage(tag)).find((language) => language !== null) ?? "EN";
}

type Setting = { language: Language | null };

/**
 * In welcher Sprache Kunden etwas sehen. Es entscheidet, was zuerst feststeht: die Adresse (?lang=en, z.B. von der
 * englischen Fassung einer Webseite), der Meeting-Typ, die Organisation und zuletzt der Browser.
 */
export const chooseLanguage = (from: { lang?: unknown; eventType?: Setting; org?: Setting; accept?: string | null }): Language =>
  readLanguage(from.lang) ?? from.eventType?.language ?? from.org?.language ?? browserLanguage(from.accept);
