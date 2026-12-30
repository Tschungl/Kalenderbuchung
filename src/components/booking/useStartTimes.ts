"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { firstDayToLoad } from "@/lib/calendarGrid";
import type { StartTimes } from "@/lib/slots";

const DAY_MS = 86_400_000;
const CHUNK_DAYS = 42;
/** So lange gelten geladene Zeiten; wer danach zurückkehrt (anderer Tab, langes Ausfüllen), bekommt neue */
const RELOAD_AFTER_MS = 5 * 60_000;

/** Startzeiten in Minuten seit 1970, jeweils mit der Zahl der längeren Termine, die dann auch noch passen */
export type Times = Map<number, number>;
/** loadedAt = Stand der Zeiten, danach richten sich auch „heute“ und der letzte buchbare Tag */
type State = { times: Times; coveredTo: number; loadedAt: number; failed: boolean };

const readTimes = ({ starts, longer }: StartTimes): Times => new Map(starts.map((start, i) => [start, longer ? Number(longer[i]) : 0]));

/**
 * Lädt freie Startzeiten blockweise (6 Wochen). Der erste Block kommt schon mit der Seite,
 * weitere werden nachgeladen, sobald `neededUntil` darüber hinausgeht.
 */
export function useStartTimes({
  org,
  event,
  first,
  now,
  firstBookable,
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
  /** Beginn eines festen Zeitraums, davor gibt es nichts zu laden */
  firstBookable?: number;
  neededUntil: (loadedAt: number) => number;
  /** Verwaltungs-Link des Termins, der verschoben wird */
  move?: string;
  /** Jede Änderung lädt alles neu (z.B. wenn die gewählte Zeit gerade vergeben wurde) */
  reloadSignal: number;
}) {
  const [state, setState] = useState<State>({
    times: first ? readTimes(first) : new Map(),
    coveredTo: first ? Date.parse(first.to) : 0,
    loadedAt: now,
    failed: false,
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
      const from = coveredTo || firstDayToLoad(Date.now(), firstBookable);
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
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const chunk = (await res.json()) as StartTimes;
        next = (s) => ({ ...s, times: new Map([...s.times, ...readTimes(chunk)]), coveredTo: Date.parse(chunk.to), failed: false });
      } catch {
        next = (s) => ({ ...s, failed: true });
      }
      loading.current = false;
      // Eine veraltete Antwort ändert nichts, stößt aber das Laden der neuen an
      setState((s) => (current === generation.current ? next(s) : { ...s }));
    },
    [org, event, move, firstBookable],
  );

  const needed = neededUntil(state.loadedAt);
  useEffect(() => {
    if (!state.failed && state.coveredTo < needed) void loadMore(state.coveredTo);
  }, [state, needed, loadMore]);

  const reload = useCallback(() => {
    generation.current++;
    setState({ times: new Map(), coveredTo: 0, loadedAt: Date.now(), failed: false });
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
