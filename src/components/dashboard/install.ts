"use client";

import { useSyncExternalStore } from "react";

/** Chrome und Edge bieten so an, die Seite als App zu installieren. */
type InstallOffer = Event & { prompt: () => Promise<unknown> };

let offer: InstallOffer | null = null;
const listeners = new Set<() => void>();
const change = (next: InstallOffer | null) => {
  offer = next;
  listeners.forEach((listener) => listener());
};

// Das Angebot kommt nur einmal pro Aufruf und irgendwann, auch auf einer anderen Seite. Darum lädt schon das Menü diese Datei.
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    change(event as InstallOffer);
  });
  window.addEventListener("appinstalled", () => change(null));
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Öffnet die Nachfrage des Browsers. `null`, wenn er keine Installation anbietet, zum Beispiel auf dem iPhone. */
export function useInstall() {
  const current = useSyncExternalStore(subscribe, () => offer, () => null);
  if (!current) return null;
  return () => {
    // Jedes Angebot gilt nur für eine Nachfrage
    change(null);
    void current.prompt();
  };
}
