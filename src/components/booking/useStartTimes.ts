"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { firstDayToLoad } from "@/lib/calendarGrid";
import type { StartTimes } from "@/lib/slots";

const DAY_MS = 86_400_000;
const CHUNK_DAYS = 42;
/** So lange gelten geladene Zeiten; wer danach zurückkehrt (anderer Tab, langes Ausfüllen), bekommt neue */
const RELOAD_AFTER_MS = 5 * 60_000;

/** Was zu einer Startzeit bekannt ist */
export type Fit = {
  /** So viele der längeren Termine passen dann auch noch */
  longer: number;
  /** Freie Plätze, nur bei Gruppen */
  seats?: number;
  /** Nur wenn Kunden sich die Person aussuchen: so viele der Längen passen bei ihr, ab der kürzesten. 0 = keine Zeit */
  at?: (host: string) => number;
};
/** Alle bekannten Startzeiten */
export type Times = Map<number, Fit>;
/** loadedAt = Stand der Zeiten, danach richten sich auch „heute“ und der letzte buchbare Tag */
type State = { times: Times; coveredTo: number; loadedAt: number; failed: boolean };

/** Wessen freie Zeiten gefragt sind, so wie /api/slots es erwartet */
export type TimesQuery = {
  org: string;
  event: string;
  /** Verwaltungs-Link des Termins, der verschoben wird */
  move?: string;
  /** Das Team trägt selbst ein: ein bestimmter Gastgeber oder „alle“ */
  team?: string;
  /** Das Team verschiebt diesen Gruppentermin für alle */
  group?: string;
};

const readTimes = ({ starts, longer, seats, hosts }: StartTimes): Times =>
  new Map(starts.map((start, i) => [start, { longer: longer ? Number(longer[i]) : 0, seats: seats?.[i], at: hosts && ((host) => Number(hosts[host]?.[i] ?? 0)) }]));

/**
 * Lädt freie Startzeiten blockweise (6 Wochen). Der erste Block kommt schon mit der Seite,
 * weitere werden nachgeladen, sobald `neededUntil` darüber hinausgeht.
 */
export function useStartTimes({
  query,
  first,
  now,
  firstBookable,
  neededUntil,
  reloadSignal,
}: {
  query: TimesQuery;
  /** Erster Block vom Server. null = der Server konnte ihn nicht laden */
  first: StartTimes | null;
  /** Zeitpunkt, zu dem der Server die Seite gerendert hat */
  now: number;
  /** Beginn eines festen Zeitraums, davor gibt es nichts zu laden */
  firstBookable?: number;
  neededUntil: (loadedAt: number) => number;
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
  const whose = new URLSearchParams(Object.entries(query).filter(([, value]) => value)).toString();

  const loadMore = useCallback(
    async (coveredTo: number) => {
      if (loading.current) return;
      loading.current = true;
      const current = generation.current;
      const from = coveredTo || firstDayToLoad(Date.now(), firstBookable);
      const range = new URLSearchParams({ from: new Date(from).toISOString(), to: new Date(from + CHUNK_DAYS * DAY_MS).toISOString() });
      let next: (s: State) => State;
      try {
        const res = await fetch(`/api/slots?${whose}&${range}`);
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
    [whose, firstBookable],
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
