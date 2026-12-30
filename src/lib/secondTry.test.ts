import { afterEach, describe, expect, it, vi } from "vitest";
import { CalendarProblem } from "./calendarProblems";
import { retryAfterMs, withPatience } from "./secondTry";

const failure = (status?: number) => Object.assign(new Error(String(status)), { status });

/** Scheitert mit diesen Fehlern und klappt danach. Liefert, wie oft es versucht wurde und wie lange das dauerte. */
async function run(errors: Error[], { repeatable = true, throttled = false, retryAfterMs = undefined as number | undefined } = {}) {
  vi.useFakeTimers();
  const start = Date.now();
  let tries = 0;
  const work = withPatience(async () => {
    const err = errors[tries++];
    if (err) throw err;
    return "geklappt";
  }, { repeatable, setback: () => ({ throttled, retryAfterMs }) }).catch((err) => `Fehler ${err.message}`);
  await vi.runAllTimersAsync();
  return { result: await work, tries, ms: Date.now() - start };
}

describe("withPatience", () => {
  afterEach(() => void vi.useRealTimers());

  it("übersteht kurze Störungen, ohne dass jemand lange wartet", async () => {
    const { result, tries, ms } = await run([failure(503), failure()]);
    expect({ result, tries }).toEqual({ result: "geklappt", tries: 3 });
    expect(ms).toBeGreaterThan(900);
    expect(ms).toBeLessThan(2100);
  });

  it("gibt nach drei Versuchen auf", async () => {
    expect(await run([503, 503, 503, 503].map(failure))).toMatchObject({ result: "Fehler 503", tries: 3 });
  });

  it("wiederholt nur, was gefahrlos ist und helfen kann", async () => {
    // Vielleicht ist der Termin schon eingetragen
    expect(await run([failure(503)], { repeatable: false })).toMatchObject({ tries: 1 });
    expect(await run([failure(404)])).toMatchObject({ tries: 1 });
    expect(await run([new CalendarProblem("access", "getrennt")])).toMatchObject({ tries: 1 });
    // Abgewiesen heißt: Es ist sicher nichts passiert
    expect(await run([failure(429)], { repeatable: false, throttled: true })).toMatchObject({ result: "geklappt", tries: 2 });
  });

  it("wartet so lange, wie der Anbieter sagt, aber höchstens sechs Sekunden", async () => {
    expect(await run([failure(429)], { throttled: true, retryAfterMs: 2000 })).toMatchObject({ result: "geklappt", ms: 2000 });
    expect(await run([failure(429)], { throttled: true, retryAfterMs: 7000 })).toMatchObject({ result: "Fehler 429", ms: 0 });
    expect(await run([failure(429), failure(429)], { throttled: true, retryAfterMs: 4000 })).toMatchObject({ result: "Fehler 429", ms: 4000 });
  });

  it("liest Retry-After als Sekunden oder als Zeitpunkt", () => {
    expect(retryAfterMs("3")).toBe(3000);
    expect(retryAfterMs(new Date(Date.now() + 5000).toUTCString())).toBeGreaterThan(3000);
    expect(retryAfterMs(new Date(Date.now() - 5000).toUTCString())).toBe(0);
    for (const nothing of [null, undefined, "", "bald"]) expect(retryAfterMs(nothing)).toBeUndefined();
  });
});
