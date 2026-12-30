import { useCallback, useEffect, useRef } from "react";
import { solving } from "@/lib/security/puzzle";

/** Der Server nimmt Lösungen 30 Minuten lang an. Wer länger am Formular sitzt, bekommt vorher eine neue Aufgabe. */
const FRESH_MS = 20 * 60_000;

/** Holt eine Aufgabe und löst sie. Ohne Verbindung kommt nichts heraus, dann meldet das Absenden den Fehler. */
async function solve(stopped: AbortSignal): Promise<string | undefined> {
  try {
    const res = await fetch("/api/check", { cache: "no-store", signal: AbortSignal.any ? AbortSignal.any([stopped, AbortSignal.timeout(10_000)]) : stopped });
    if (!res.ok) return undefined;
    const { task } = (await res.json()) as { task: string };
    const steps = solving(task);
    for (;;) {
      const step = steps.next();
      if (step.done) return step.value;
      // Zwischendurch ist der Browser dran, damit Tippen und Blättern flüssig bleiben
      await new Promise((resolve) => setTimeout(resolve));
      if (stopped.aborted) return undefined;
    }
  } catch {
    return undefined;
  }
}

/**
 * Unsichtbare Bot-Prüfung (siehe src/lib/security/botCheck.ts). Gerechnet wird, sobald das Formular zu sehen ist.
 * `take` liefert die Lösung, `prepare` rechnet nach einem Fehlschlag schon einmal die nächste: Jede gilt nur für eine Anfrage.
 */
export function useBotCheck(active = true) {
  const current = useRef<{ at: number; done: boolean; stop: AbortController; solution: Promise<string | undefined> } | null>(null);

  const prepare = useCallback(() => {
    const stop = new AbortController();
    const next = { at: Date.now(), done: false, stop, solution: solve(stop.signal) };
    void next.solution.then(() => (next.done = true));
    current.current = next;
    return next;
  }, []);

  const take = useCallback(async () => {
    const ready = current.current;
    const solution = ready && Date.now() - ready.at < FRESH_MS ? await ready.solution : undefined;
    const taken = solution ?? (await prepare().solution);
    current.current = null;
    return taken;
  }, [prepare]);

  useEffect(() => {
    if (!active) return;
    if (!current.current) prepare();
    return () => {
      // Eine fertige Lösung bleibt, wenn jemand nur kurz zu den Zeiten zurückgeht
      if (!current.current || current.current.done) return;
      current.current.stop.abort();
      current.current = null;
    };
  }, [active, prepare]);

  return { take, prepare };
}
