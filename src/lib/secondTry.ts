import { CalendarProblem, inDoubt } from "@/lib/calendarProblems";

/** Länger wartet niemand auf eine Seite oder eine Buchung, dann lieber eine Fehlermeldung */
const PATIENCE_MS = 6_000;
const TRIES = 3;

/** `throttled`: Der Anbieter hat die Anfrage abgewiesen, weil gerade zu viele kommen. `retryAfterMs`: So lange soll die App warten. */
export type Setback = { throttled: boolean; retryAfterMs?: number };

/**
 * Google und Outlook weisen Anfragen ab, wenn zu viele auf einmal kommen, und haben manchmal kurze Störungen. Einen Moment
 * später klappt es meistens, davon soll niemand etwas merken.
 *
 * Nach einer Abweisung ist sicher nichts passiert, sie lässt sich immer wiederholen. Bei einer Störung ist das offen, deshalb
 * nur, was zweimal dasselbe bewirkt wie einmal (`repeatable`).
 */
export async function withPatience<T>(ask: () => Promise<T>, { repeatable, setback }: { repeatable: boolean; setback: (err: unknown) => Setback }): Promise<T> {
  const until = Date.now() + PATIENCE_MS;
  for (let tries = 1; ; tries++) {
    try {
      return await ask();
    } catch (err) {
      const { throttled, retryAfterMs } = setback(err);
      const hopeful = !(err instanceof CalendarProblem) && (throttled || (repeatable && inDoubt(err)));
      // Der Zufall verteilt Anfragen, die gleichzeitig abgewiesen wurden
      const wait = retryAfterMs ?? 250 * 3 ** (tries - 1) * (1 + Math.random());
      if (!hopeful || tries === TRIES || Date.now() + wait > until) throw err;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}

/** `Retry-After` in Millisekunden. Statt Sekunden darf dort auch ein Zeitpunkt stehen. */
export function retryAfterMs(header: string | null | undefined): number | undefined {
  if (!header) return undefined;
  const ms = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
  return Number.isNaN(ms) ? undefined : Math.max(0, ms);
}
