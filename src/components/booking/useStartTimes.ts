"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { StartTimes } from "@/lib/slots";

const DAY_MS = 86_400_000;
const CHUNK_DAYS = 42;
/** So lange gelten geladene Zeiten; wer danach zurückkehrt (anderer Tab, langes Ausfüllen), bekommt neue */
const RELOAD_AFTER_MS = 5 * 60_000;

/** loadedAt = Stand der Zeiten, danach richten sich auch „heute“ und der letzte buchbare Tag */
type State = { starts: number[]; coveredTo: number; loadedAt: number; error: string | null };

/**
 * Lädt freie Startzeiten blockweise (6 Wochen). Der erste Block kommt schon mit der Seite,
 * weitere werden nachgeladen, sobald `neededUntil` darüber hinausgeht.
 */
export function useStartTimes({
  org,
  event,
  first,
  now,
  neededUntil,
  move,
  reloadSignal,
}: {
  org: string;
  event: string;
  /** Erster Block vom Server. null = der Server konnte ihn nicht laden */
  first: StartTimes | null;
  /** Zeitpunkt, zu dem der Server die Seite gerendert hat */
  now: number;
  neededUntil: (loadedAt: number) => number;
  /** Verwaltungs-Link des Termins, der verschoben wird */
  move?: string;
  /** Jede Änderung lädt alles neu (z.B. wenn die gewählte Zeit gerade vergeben wurde) */
  reloadSignal: number;
}) {
  const [state, setState] = useState<State>({
    starts: first?.starts ?? [],
    coveredTo: first ? Date.parse(first.to) : 0,
    loadedAt: now,
    error: null,
  });
  const loading = useRef(false);
  const handledSignal = useRef(reloadSignal);
  /** Nach einem Neuladen dürfen ältere Antworten nichts mehr überschreiben */
  const generation = useRef(0);

  const loadMore = useCallback(
    async (coveredTo: number) => {
      if (loading.current) return;
      loading.current = true;
      const current = generation.current;
      const from = coveredTo || Math.floor(Date.now() / DAY_MS) * DAY_MS - DAY_MS;
      const query = new URLSearchParams({
        org,
        event,
        from: new Date(from).toISOString(),
        to: new Date(from + CHUNK_DAYS * DAY_MS).toISOString(),
        ...(move ? { move } : {}),
      });
      let next: (s: State) => State;
      try {
        const res = await fetch(`/api/slots?${query}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        const chunk = data as StartTimes;
        next = (s) => ({ ...s, starts: [...new Set([...s.starts, ...chunk.starts])], coveredTo: Date.parse(chunk.to), error: null });
      } catch {
        next = (s) => ({ ...s, error: "Die freien Zeiten konnten nicht geladen werden." });
      }
      loading.current = false;
      // Eine veraltete Antwort ändert nichts, stößt aber das Laden der neuen an
      setState((s) => (current === generation.current ? next(s) : { ...s }));
    },
    [org, event, move],
  );

  const needed = neededUntil(state.loadedAt);
  useEffect(() => {
    if (!state.error && state.coveredTo < needed) void loadMore(state.coveredTo);
  }, [state, needed, loadMore]);

  const reload = useCallback(() => {
    generation.current++;
    setState({ starts: [], coveredTo: 0, loadedAt: Date.now(), error: null });
  }, []);

  useEffect(() => {
    if (handledSignal.current === reloadSignal) return;
    handledSignal.current = reloadSignal;
    reload();
  }, [reloadSignal, reload]);

  // Läuft auch, wenn jemand vom Formular zu den Zeiten zurückkehrt: dazwischen ist die Auswahl ausgeblendet (Activity)
  useEffect(() => {
    const reloadIfOld = () => {
      if (document.visibilityState === "visible" && Date.now() - state.loadedAt > RELOAD_AFTER_MS) reload();
    };
    reloadIfOld();
    document.addEventListener("visibilitychange", reloadIfOld);
    return () => document.removeEventListener("visibilitychange", reloadIfOld);
  }, [state.loadedAt, reload]);

  return { ...state, reload };
}
