import { describe, expect, it } from "vitest";
import { answerLines, checkAnswer, collectAnswers, intakePlace, missingIntake, parseIntake, storedAnswers, type IntakeQuestion } from "./intake";

const question = (change: Partial<IntakeQuestion>): IntakeQuestion => ({ id: "f", text: "Frage?", kind: "text", required: true, options: [], ...change });
const config = parseIntake({
  enabled: true,
  mode: "form",
  questions: [
    { id: "it", text: "Wer aus der IT nimmt teil?", kind: "participant", required: true },
    { id: "ziel", text: "Was ist das Ziel des Projekts?", kind: "text", required: true },
    { id: "budget", text: "Budget", kind: "select", required: false, options: ["bis 10.000 €", "mehr"] },
  ],
});

describe("Fragen an den Kunden", () => {
  it("liest alte und kaputte Einstellungen", () => {
    // Vor der Auswahl „Formular oder Chat“ liefen eingeschaltete Fragen über den Chat
    expect(parseIntake({ enabled: true, questions: [{ id: "a", text: "Thema?" }] })).toMatchObject({ mode: "chat", questions: [{ kind: "text", required: true, options: [] }] });
    expect(parseIntake({ enabled: false }).mode).toBe("form");
    expect(parseIntake({ enabled: "ja" }).enabled).toBe(false);
    expect(parseIntake(null).questions).toEqual([]);
  });

  it("stellt Fragen im Formular, wenn der Assistent nicht eingerichtet ist", () => {
    const chat = { ...config, mode: "chat" as const };
    expect([intakePlace(chat, true), intakePlace(chat, false), intakePlace(config, true)]).toEqual(["chat", "form", "form"]);
    expect(intakePlace({ ...chat, enabled: false }, true)).toBeNull();
    expect(intakePlace({ ...chat, questions: [] }, true)).toBeNull();
  });

  it("prüft jede Art von Antwort", () => {
    const color = question({ kind: "select", options: ["Rot", "Blau, hell"] });
    const days = question({ kind: "multi", options: ["Montag", "Dienstag", "Freitag"] });
    const phone = question({ kind: "phone" });
    const consent = question({ kind: "checkbox" });
    const cases: [IntakeQuestion, unknown, string][] = [
      [question({}), "  Neue\n Webseite ", "Neue Webseite"],
      [question({ kind: "long" }), "Zeile 1\nZeile 2", "Zeile 1\nZeile 2"],
      [color, "rot", "Rot"],
      [color, "Blau, hell", "Blau, hell"],
      [days, ["Freitag", "Montag"], "Montag, Freitag"],
      [days, "freitag; montag", "Montag, Freitag"],
      [phone, "+49 (0)30 / 123-456", "+49 (0)30 / 123-456"],
      [consent, true, "Ja"],
      [consent, false, ""],
      [{ ...consent, required: false }, undefined, "Nein"],
      [question({}), undefined, ""],
    ];
    for (const [q, input, answer] of cases) expect(checkAnswer(q, input)).toEqual({ answer });
    const wrong: [IntakeQuestion, unknown][] = [
      [color, "Grün"],
      [color, ["Rot", "Blau, hell"]],
      [days, ["Sonntag"]],
      [phone, "ruf mich an"],
      [phone, "12"],
      [question({}), "x".repeat(501)],
    ];
    for (const [q, input] of wrong) expect(checkAnswer(q, input)).toHaveProperty("problem");
  });

  it("sammelt alle Antworten und nennt, was fehlt", () => {
    const person = { name: "Ida", email: "IDA@firma.de" };
    expect(collectAnswers(config, {})).toEqual({ error: "Bitte noch beantworten: „Wer aus der IT nimmt teil?“, „Was ist das Ziel des Projekts?“" });
    expect(collectAnswers(config, { it: "Ida", ziel: "CRM" })).toEqual({ error: expect.stringContaining("Name und E-Mail") });
    expect(collectAnswers(config, { it: person, ziel: person })).toEqual({ error: expect.stringContaining("einen Text") });
    expect(collectAnswers(config, { it: person, ziel: "CRM", budget: "viel" })).toEqual({ error: expect.stringContaining("bis 10.000 €, mehr") });
    // Geerbte Eigenschaften von Objekten sind keine Antworten
    expect(collectAnswers(parseIntake({ enabled: true, questions: [{ id: "constructor", text: "Firma?" }] }), {})).toHaveProperty("error");

    const collected = collectAnswers(config, { it: person, ziel: "CRM", budget: "MEHR" });
    if ("error" in collected) throw new Error(collected.error);
    expect(collected.participants).toEqual([{ name: "Ida", email: "ida@firma.de", questionId: "it" }]);
    const stored = storedAnswers(config, collected.answers, collected.participants);
    expect(answerLines(stored)).toEqual(["Wer aus der IT nimmt teil? Ida <ida@firma.de>", "Was ist das Ziel des Projekts? CRM", "Budget: mehr"]);
  });

  it("erkennt im Chat fehlende Pflichtfragen", () => {
    expect(missingIntake(config, [], []).map((q) => q.id)).toEqual(["it", "ziel"]);
    expect(missingIntake(config, [{ questionId: "ziel", question: "", answer: "CRM" }], [{ email: "it@firma.de", questionId: "it" }])).toEqual([]);
  });
});
