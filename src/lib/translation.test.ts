import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mergeTranslation } from "./eventTypeForm";
import { NO_FOLLOW_UP } from "./followUp";
import { IntakeConfigSchema, answersIn, collectAnswers, questionsIn } from "./intake";
import { CustomerError, errorTexts } from "./texts/errors";
import { customerTexts, inLanguage, translator, untranslated, type Translation } from "./translation";

const create = vi.hoisted(() => vi.fn());
vi.mock("@anthropic-ai/sdk", () => ({ default: class { beta = { messages: { create } }; } }));

const translation: Translation = {
  auto: true,
  language: "EN",
  texts: { Erstgespräch: "Introductory call", "Worum geht es?": "What is it about?", "Neubau, privat": "New build, private", Umbau: "Conversion", "Bitte klingeln.\nDanke!": "Please ring.\nThank you!" },
};
const intake = IntakeConfigSchema.parse({
  enabled: true,
  mode: "form",
  questions: [
    { id: "thema", text: "Worum geht es?", kind: "multi", options: ["Neubau, privat", "Umbau", "Sonstiges"] },
    { id: "ziel", text: "Was ist dein Ziel?", kind: "text", required: false },
  ],
});
const source = { title: "Erstgespräch", description: "", customerNote: "Bitte klingeln.\r\nDanke!", intake, followUp: { ...NO_FOLLOW_UP, subject: "Danke" } };

describe("Texte in der Sprache des Kunden", () => {
  it("zeigt die Übersetzung nur in ihrer Sprache und sonst das Original", () => {
    const et = { ...source, translation };
    expect(inLanguage(et, "EN")).toMatchObject({ title: "Introductory call", customerNote: "Please ring.\nThank you!" });
    expect(inLanguage(et, "SIE")).toMatchObject({ title: "Erstgespräch" });
    expect(translator(et, "EN")("Ein neuer Text")).toBe("Ein neuer Text");
    expect(translator(et, "EN")("constructor")).toBe("constructor");
    const german: Translation = { auto: true, language: "DE", texts: { "Site visit": "Besichtigung" } };
    expect(translator({ translation: german }, "DU")("Site visit")).toBe("Besichtigung");
    expect(translator({ translation: german }, "EN")("Site visit")).toBe("Site visit");
  });

  it("speichert Antworten im Original und zeigt sie dem Kunden übersetzt", () => {
    const et = { intake, translation };
    expect(questionsIn(et, "EN")[0]).toMatchObject({ text: "What is it about?", options: ["Neubau, privat", "Umbau", "Sonstiges"], labels: ["New build, private", "Conversion", "Sonstiges"] });
    const { answers } = collectAnswers(intake, { thema: ["Umbau", "Neubau, privat"], ziel: "Umbau" }, translator(et, "EN"));
    expect(answers[0]).toEqual({ questionId: "thema", question: "Worum geht es?", answer: "Neubau, privat, Umbau" });
    // Was der Kunde selbst schreibt, übersetzt niemand
    expect(answersIn(et, answers, "EN").map((a) => a.answer)).toEqual(["New build, private, Conversion", "Umbau"]);
    expect(answersIn(et, answers, "SIE")).toEqual(answers);
  });

  it("nennt in Meldungen die übersetzte Frage", () => {
    const problem = (input: object) => {
      try {
        collectAnswers(intake, input as never, translator({ translation }, "EN"));
      } catch (err) {
        return (err as CustomerError).text(errorTexts("EN"));
      }
    };
    expect(problem({})).toContain("What is it about?");
    expect(problem({ thema: ["Falsch"] })).toMatch(/What is it about\?.*Conversion/);
  });

  it("sammelt nur, was Kunden wirklich lesen", () => {
    expect(customerTexts(source)).toEqual(["Erstgespräch", "Worum geht es?", "Neubau, privat", "Umbau", "Sonstiges", "Was ist dein Ziel?", "Bitte klingeln.\nDanke!"]);
    expect(customerTexts({ ...source, intake: { ...intake, enabled: false } })).toEqual(["Erstgespräch", "Bitte klingeln.\nDanke!"]);
    expect(untranslated(customerTexts(source), translation)).toEqual(["Sonstiges", "Was ist dein Ziel?"]);
  });

  it("vergisst beim Speichern Übersetzungen zu geänderten und geleerten Texten, aber keine aus einem anderen Tab", () => {
    const texts = { Umbau: "", Erstgespräch: "First meeting", Veraltet: "Old" };
    expect(mergeTranslation({ ...source, translation: { auto: true, language: "EN", texts } }, translation).texts).toEqual({
      Erstgespräch: "First meeting", "Worum geht es?": "What is it about?", "Neubau, privat": "New build, private", "Bitte klingeln.\nDanke!": "Please ring.\nThank you!",
    });
  });
});

describe.skipIf(!process.env.DATABASE_URL)("Übersetzen mit der KI", async () => {
  const { db } = await import("./db");
  const { translateEventType } = await import("./translate");
  const { createFixture } = await import("@/test/fixtures");
  let f: Awaited<ReturnType<typeof createFixture>>;
  beforeAll(async () => {
    f = await createFixture("uebersetzung");
    vi.stubEnv("ANTHROPIC_API_KEY", "test");
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await f.remove();
  });
  beforeEach(() => create.mockReset());
  const answer = (target: string, texts: string[]) => ({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ target, translations: texts.map((text, id) => ({ id, text })) }) }] });
  const stored = async (id: string) => (await db.eventType.findUniqueOrThrow({ where: { id } })).translation as Translation;

  it("übersetzt nur, was fehlt, und lässt eigene Fassungen stehen", async () => {
    const et = await f.eventType({ title: "Erstgespräch", description: "Kurz und klar", translation: { auto: true, language: "EN", texts: { Erstgespräch: "Hello call" } } });
    create.mockResolvedValueOnce(answer("EN", ["Short and clear"]));
    expect(await translateEventType(et.id)).toBe("done");
    expect(JSON.parse(create.mock.calls[0][0].messages[0].content)).toEqual([{ id: 0, text: "Kurz und klar" }]);
    expect(await stored(et.id)).toEqual({ auto: true, language: "EN", texts: { Erstgespräch: "Hello call", "Kurz und klar": "Short and clear" } });
    expect(await translateEventType(et.id)).toBe("nothing");
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("übersetzt englische Texte ins Deutsche", async () => {
    const et = await f.eventType({ title: "Site visit", translation: { auto: true, language: "EN", texts: {} } });
    create.mockResolvedValueOnce(answer("DE", ["Besichtigung"]));
    expect(await translateEventType(et.id)).toBe("done");
    expect(await stored(et.id)).toMatchObject({ language: "DE", texts: { "Site visit": "Besichtigung" } });
  });

  it("überschreibt nichts, was während der Übersetzung eingetragen wurde", async () => {
    const et = await f.eventType({ title: "Umbau", translation: { auto: true, language: "EN", texts: {} } });
    create.mockImplementationOnce(async () => {
      await db.eventType.update({ where: { id: et.id }, data: { translation: { auto: true, language: "EN", texts: { Umbau: "Refurbishment" } } } });
      return answer("EN", ["Conversion"]);
    });
    await translateEventType(et.id);
    expect((await stored(et.id)).texts).toEqual({ Umbau: "Refurbishment" });
  });

  it("lässt bei einem Ausfall und ausgeschaltet alles, wie es ist", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const et = await f.eventType({ title: "Beratung", translation: { auto: true, language: "EN", texts: {} } });
    create.mockRejectedValueOnce(new Error("weg")).mockResolvedValueOnce({ stop_reason: "max_tokens", content: [] });
    expect(await translateEventType(et.id)).toBe("failed");
    expect(await translateEventType(et.id)).toBe("failed");
    expect((await stored(et.id)).texts).toEqual({});
    const off = await f.eventType({ translation: { auto: false, language: "EN", texts: {} } });
    expect(await translateEventType(off.id)).toBe("nothing");
    expect(create).toHaveBeenCalledTimes(2);
    vi.restoreAllMocks();
  });
});
