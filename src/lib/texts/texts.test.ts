import { describe, expect, it } from "vitest";
import { assistantTexts } from "./assistant";
import { errorTexts } from "./errors";
import { mailTexts } from "./mail";
import { pageTexts } from "./page";
import { browserLanguage, chooseLanguage, readLanguage, voiceOf, type Voice } from "./voice";

/** Alle Texte mit ihrem Ort, z.B. „cancel.booking.open“. Funktionen bekommen Platzhalter. */
function flatten(value: unknown, path = ""): [path: string, text: string][] {
  if (typeof value === "string") return [[path, value]];
  if (typeof value === "function") return [2, 1440, 90].flatMap((n) => flatten((value as (...args: unknown[]) => unknown)(...sample(path, n)), `${path}()`));
  return Object.entries(value as object).flatMap(([key, inner]) => flatten(inner, path ? `${path}.${key}` : key));
}

/** Zahlen für Texte mit Anzahl, Listen für Aufzählungen, sonst Namen */
function sample(path: string, n: number) {
  if (/minutes$|minutesWith|freeTimes|colleague(Name|Email)|removeColleague|offset$|tooManyGuests|tooLong$/.test(path)) return [n, "X"];
  if (/checkInput|unanswered|onlyOneOf|onlyFrom/.test(path)) return [["X"]];
  return ["X", "Y", "Z", n > 2];
}

const all = (voice: Voice) => ({
  ...Object.fromEntries(flatten(pageTexts(voice), "page")),
  ...Object.fromEntries(flatten(mailTexts(voice), "mail")),
  ...Object.fromEntries(flatten(assistantTexts(voice), "assistant")),
  ...Object.fromEntries(flatten(errorTexts(voice === "EN" ? "EN" : "DE"), "errors")),
});

describe("Texte für Kunden", () => {
  it("sind in allen Fassungen vollständig", () => {
    const [sie, du, en] = [all("SIE"), all("DU"), all("EN")];
    expect(Object.keys(sie).length).toBeGreaterThan(150);
    expect(Object.keys(du)).toEqual(expect.arrayContaining(Object.keys(sie)));
    expect(Object.keys(en).sort()).toEqual(Object.keys(sie).sort());
    for (const [path, text] of Object.entries({ ...sie, ...du, ...en })) expect(text.trim(), path).not.toBe("");
  });

  it("mischen die Anreden nicht", () => {
    for (const [path, text] of Object.entries(all("SIE"))) expect(text, path).not.toMatch(/\b(du|dich|dir|dein\w*|euch|euer)\b/i);
    for (const [path, text] of Object.entries(all("DU"))) expect(text, path).not.toMatch(/\b(Sie|Ihnen|Ihr\w*)\b/);
  });

  it("sind auf Englisch wirklich englisch", () => {
    // Die Anweisung an den Assistenten sieht kein Kunde, sie ist immer deutsch
    const { "assistant.address": _, ...shown } = all("EN");
    for (const [path, text] of Object.entries(shown)) {
      expect(text, path).not.toMatch(/[äöüß„]|\b(der|die|das|und|nicht|ist|ein|eine|mit|bitte|Uhr|Termin|Anfrage)\b/i);
    }
  });
});

describe("Sprache des Kunden", () => {
  it("liest Angaben aus Adresse und Browser", () => {
    expect(["en", "EN-us", "de-AT", " de "].map(readLanguage)).toEqual(["EN", "EN", "DE", "DE"]);
    for (const other of ["fr", "deu", "england", "", null, undefined, 5]) expect(readLanguage(other)).toBeNull();
    expect(browserLanguage("de-DE,de;q=0.9,en;q=0.8")).toBe("DE");
    expect(browserLanguage("en-US,en;q=0.9,de;q=0.8")).toBe("EN");
    // Die Reihenfolge entscheidet nicht, sondern die Gewichtung
    expect(browserLanguage("en;q=0.2, de;q=0.9")).toBe("DE");
    expect(browserLanguage("fr-FR,fr;q=0.9,de;q=0.5,en;q=0.3")).toBe("DE");
    // Wer weder Deutsch noch Englisch eingestellt hat, versteht eher Englisch
    expect(browserLanguage("fr-FR,fr;q=0.9")).toBe("EN");
    expect(browserLanguage("en;q=0,fr")).toBe("EN");
    for (const none of [null, undefined, "", "*", ";;;"]) expect(browserLanguage(none)).toBe("DE");
  });

  it("richtet sich zuerst nach der Adresse, dann nach den Einstellungen, zuletzt nach dem Browser", () => {
    const accept = "en-US";
    const DE = { language: "DE" } as const;
    const EN = { language: "EN" } as const;
    const open = { language: null };
    expect(chooseLanguage({ lang: "de", eventType: EN, org: EN, accept })).toBe("DE");
    expect(chooseLanguage({ lang: "klingonisch", eventType: EN, org: DE, accept: "de" })).toBe("EN");
    expect(chooseLanguage({ eventType: open, org: DE, accept })).toBe("DE");
    expect(chooseLanguage({ eventType: open, org: open, accept })).toBe("EN");
    expect(chooseLanguage({ org: open })).toBe("DE");
  });

  it("kennt eine Anrede nur auf Deutsch", () => {
    expect([voiceOf("DE", "SIE"), voiceOf("DE", "DU"), voiceOf("EN", "SIE"), voiceOf("EN", "DU")]).toEqual(["SIE", "DU", "EN", "EN"]);
    expect(pageTexts("SIE").yourAnswer).toBe("Ihre Antwort");
    expect(mailTexts("DU").hello("Kim")).toBe("Hallo Kim,");
  });
});
