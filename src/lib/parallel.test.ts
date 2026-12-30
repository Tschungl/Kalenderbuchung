import { describe, expect, it } from "vitest";
import { atMost, inParallel, inTurn } from "./parallel";

const pause = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));

describe("inTurn", () => {
  it("erledigt alles mit demselben Schlüssel nacheinander und reicht das Ergebnis weiter", async () => {
    const log: string[] = [];
    const add = (name: string) =>
      inTurn<number>("kurs", async (before = 0) => {
        log.push(`${name} beginnt nach ${before}`);
        await pause();
        log.push(`${name} fertig`);
        return before + 1;
      });
    expect(await Promise.all([add("a"), add("b"), add("c")])).toEqual([1, 2, 3]);
    expect(log).toEqual(["a beginnt nach 0", "a fertig", "b beginnt nach 1", "b fertig", "c beginnt nach 2", "c fertig"]);
    // Wartet niemand mehr, beginnt es von vorn
    expect(await add("d")).toBe(1);
  });

  it("lässt andere Schlüssel nicht warten und macht nach einem Fehler weiter", async () => {
    const order: string[] = [];
    const slow = inTurn("a", async () => {
      await pause(20);
      order.push("langsam");
      throw new Error("kaputt");
    });
    const next = inTurn<string>("a", async (before) => {
      order.push("danach");
      return `ohne Ergebnis: ${before}`;
    });
    const other = inTurn("b", async () => void order.push("anderer Schlüssel"));
    await expect(slow).rejects.toThrow("kaputt");
    expect(await next).toBe("ohne Ergebnis: undefined");
    await other;
    expect(order).toEqual(["anderer Schlüssel", "langsam", "danach"]);
  });
});

describe("atMost", () => {
  it("lässt nie mehr als erlaubt gleichzeitig laufen, auch nach Fehlern, und der Reihe nach", async () => {
    let running = 0;
    let most = 0;
    const started: number[] = [];
    const work = (n: number) =>
      atMost(2, "postfach", 1000, async () => {
        started.push(n);
        most = Math.max(most, ++running);
        await pause();
        running--;
        if (n % 3 === 0) throw new Error("kaputt");
        return n;
      });
    const results = await Promise.allSettled([1, 2, 3, 4, 5, 6, 7].map(work));
    expect(results.map((r) => r.status === "fulfilled")).toEqual([true, true, false, true, true, false, true]);
    expect(started).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(most).toBe(2);
  });

  it("lässt andere Schlüssel nicht warten", async () => {
    const order: string[] = [];
    await Promise.all([atMost(1, "a", 1000, async () => (await pause(20), order.push("a"))), atMost(1, "b", 1000, async () => order.push("b"))]);
    expect(order).toEqual(["b", "a"]);
  });

  it("gibt auf, wer zu lange auf seinen Platz wartet, und danach geht es für die anderen weiter", async () => {
    let answer = () => {};
    const hanging = atMost(1, "hängt", 10, () => new Promise<void>((resolve) => (answer = resolve)));
    const impatient = atMost(1, "hängt", 10, async () => "zu spät");
    const patient = atMost(1, "hängt", 1000, async () => "dran");
    await expect(impatient).rejects.toMatchObject({ status: 429 });
    answer();
    await hanging;
    expect(await patient).toBe("dran");
  });
});

describe("inParallel", () => {
  it("bearbeitet alles, aber nie mehr als erlaubt gleichzeitig", async () => {
    let running = 0;
    let most = 0;
    const done: number[] = [];
    await inParallel([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      most = Math.max(most, ++running);
      await pause();
      running--;
      done.push(n);
    });
    expect(most).toBe(3);
    expect(done.sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
});
