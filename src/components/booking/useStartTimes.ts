"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { StartTimes } from "@/lib/slots";

const DAY_MS = 86_400_000;
const CHUNK_DAYS = 42;
/** Nach dieser Zeit im Hintergrund-Tab werden die Zeiten beim Zurückkehren neu geladen */
const RELOAD_AFTER_MS = 5 * 60_000;

type State = { starts: number[]; coveredTo: number; error: string | null };
const EMPTY: State = { starts: [], coveredTo: 0, error: null };

/**
 * Lädt freie Startzeiten blockweise (6 Wochen). Der erste Block kommt schon mit der Seite,
 * weitere werden nachgeladen, sobald `neededUntil` darüber hinausgeht.
 */
export function useStartTimes({
  org,
  event,
  initial,
  neededUntil,
  move,
}: {
  org: string;
  event: string;
  initial: Promise<StartTimes | null>;
  neededUntil: number;
  /** Verwaltungs-Link des Termins, der verschoben wird */
  move?: string;
}) {
  const [state, setState] = useState<State>(EMPTY);
  const [ready, setReady] = useState(false);
  const loading = useRef(false);
  const loadedAt = useRef(0);
  /** Nach einem Neuladen dürfen ältere Antworten nichts mehr überschreiben */
  const generation = useRef(0);

  useEffect(() => {
    let active = true;
    // Vom Server gestreamte Promises kennen nur ein einfaches then(), deshalb umwandeln
    Promise.resolve(initial)
      .catch(() => null)
      .then((first) => {
        if (!active) return;
        loadedAt.current = Date.now();
        if (first) setState({ starts: first.starts, coveredTo: Date.parse(first.to), error: null });
        setReady(true);
      });
    return () => {
      active = false;
    };
  }, [initial]);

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
      let next: ((s: State) => State) | null = null;
      try {
        const res = await fetch(`/api/slots?${query}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        const chunk = data as StartTimes;
        next = (s) => ({ starts: [...new Set([...s.starts, ...chunk.starts])], coveredTo: Date.parse(chunk.to), error: null });
      } catch {
        next = (s) => ({ ...s, error: "Die freien Zeiten konnten nicht geladen werden." });
      }
      loading.current = false;
      if (current === generation.current) {
        if (!coveredTo) loadedAt.current = Date.now();
        setState(next);
      } else setState((s) => ({ ...s }));
    },
    [org, event, move],
  );

  useEffect(() => {
    if (ready && !state.error && state.coveredTo < neededUntil) void loadMore(state.coveredTo);
  }, [ready, state, neededUntil, loadMore]);

  const reload = useCallback(() => {
    generation.current++;
    setState(EMPTY);
  }, []);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible" && loadedAt.current && Date.now() - loadedAt.current > RELOAD_AFTER_MS) reload();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [reload]);

  return { starts: state.starts, coveredTo: state.coveredTo, error: state.error, reload };
}
