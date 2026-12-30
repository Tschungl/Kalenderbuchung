import { describe, expect, it } from "vitest";
import { periodText, propose, readDays, report, summary, type Option } from "./absencePlan";
import { both, teamTexts, type Both } from "@/lib/texts/team";

const t = teamTexts("DE");

const option = (id: string, change: Partial<Option> = {}): Option => ({ id, name: id, able: true, note: both("", ""), free: true, usual: true, ...change });
const at = (key: string, start: number, options: Option[], minutes = 60) => ({ key, start, end: start + minutes, options });
const plan = (...appointments: ReturnType<typeof at>[]) => Object.fromEntries(propose(appointments));

describe("Zeitraum einer Abwesenheit", () => {
  const today = "2026-12-30";
  it("beginnt frühestens heute", () => {
    expect(readDays("2027-01-04", "2027-01-08", today)).toEqual({ from: "2027-01-04", to: "2027-01-08" });
    expect(readDays("2026-12-24", "2027-01-08", today)).toEqual({ from: today, to: "2027-01-08" });
    expect(readDays(today, today, today)).toEqual({ from: today, to: today });
  });

  it("steht so da, wie man ihn sagt", () => {
    const text = (from: string, to: string) => periodText({ from, to }).de;
    expect(text("2027-01-04", "2027-01-04")).toBe("am Montag, 4. Januar");
    expect(text("2027-01-04", "2027-01-08")).toBe("vom 4. bis 8. Januar");
    expect(text("2027-01-28", "2027-02-05")).toBe("vom 28. Januar bis 5. Februar");
    expect(text("2026-12-28", "2027-01-05")).toBe("vom 28. Dezember 2026 bis 5. Januar 2027");
    expect(periodText({ from: "2027-01-04", to: "2027-01-08" }).en).toBe("from 4 to 8 January");
  });

  it("lehnt ab, was keinen Sinn ergibt", () => {
    for (const [from, to] of [["2027-01-08", "2027-01-04"], ["2026-12-01", "2026-12-29"], ["2027-01-04", ""], [undefined, undefined], ["2027-02-30", "2027-03-01"], ["2027-01-04", "2099-01-01"], [["2027-01-04"], "2027-01-08"]]) {
      expect(readDays(from, to, today), `${from} bis ${to}`).toBeNull();
    }
  });
});

describe("Vorschlag, wer übernimmt", () => {
  it("nimmt zuerst, wer solche Termine ohnehin annimmt, und verteilt gleichmäßig", () => {
    const team = [option("ada", { usual: false }), option("ben"), option("cem")];
    expect(plan(at("a", 0, team), at("b", 60, team), at("c", 120, team))).toEqual({ a: "ben", b: "cem", c: "ben" });
    expect(plan(at("a", 0, [option("ada", { usual: false })]))).toEqual({ a: "ada" });
  });

  it("gibt niemandem zwei Termine zur selben Zeit", () => {
    const team = [option("ben"), option("ada", { usual: false })];
    expect(plan(at("a", 0, team), at("b", 30, team), at("c", 60, team))).toEqual({ a: "ben", b: "ada", c: "ben" });
    // Für den dritten ist niemand mehr da
    expect(plan(at("a", 0, team), at("b", 0, team), at("c", 0, team))).toEqual({ a: "ben", b: "ada" });
  });

  it("schlägt niemanden außerhalb der eigenen Arbeitszeit vor", () => {
    expect(plan(at("a", 0, [option("ben", { free: false }), option("ada", { free: false, able: false })]))).toEqual({});
    expect(plan(at("a", 0, []))).toEqual({});
  });

  it("rechnet unabhängig von der Reihenfolge", () => {
    const team = [option("ben"), option("cem")];
    const list = [at("a", 0, team), at("b", 0, team), at("c", 60, team)];
    expect(plan(...list)).toEqual(plan(list[2], list[0], list[1]));
  });
});

it("meldet, was geklappt hat und was nicht", () => {
  const same = (text: string) => both(text, text);
  const outcome = { blocked: false, handed: 0, cancelled: 0, failed: [] as Both[] };
  expect(report({ ...outcome, blocked: true }).de).toBe("Neue Buchungen sind gesperrt.");
  expect(report({ ...outcome, blocked: true, handed: 3, cancelled: 1 }).de).toBe("Neue Buchungen sind gesperrt. 3 Termine sind übergeben. Ein Termin ist abgesagt.");
  expect(report({ ...outcome, failed: ["A", "B"].map(same) }).de).toBe("A\nB");
  expect(report({ ...outcome, handed: 1, failed: ["A", "B", "C", "D", "E", "F"].map(same) }).de).toBe("Ein Termin ist übergeben.\nA\nB\nC\nD\nBei 2 weiteren Terminen hat es auch nicht geklappt.");
});

it("sagt in einem Satz, was passieren wird", () => {
  expect([summary(3, 0, t), summary(1, 0, t), summary(0, 2, t), summary(0, 1, t), summary(3, 1, t)]).toEqual([
    "3 Termine übergeben", "Einen Termin übergeben", "2 Termine absagen", "Einen Termin absagen", "3 übergeben und 1 absagen",
  ]);
  expect(summary(3, 1, teamTexts("EN"))).toBe("Hand over 3 and cancel 1");
});
