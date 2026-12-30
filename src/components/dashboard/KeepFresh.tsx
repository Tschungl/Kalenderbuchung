"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

const STALE_AFTER_MS = 60_000;

/**
 * Wer nach einer Pause zurückkehrt, sieht den aktuellen Stand: morgens im offenen Tab oder beim Öffnen der App auf dem
 * Handy, die keinen Knopf zum Neuladen hat. Angefangene Eingaben bleiben stehen.
 */
export function KeepFresh() {
  const router = useRouter();
  useEffect(() => {
    let leftAt = Infinity;
    const onChange = () => {
      if (document.visibilityState === "hidden") leftAt = Date.now();
      else if (Date.now() - leftAt > STALE_AFTER_MS) router.refresh();
    };
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, [router]);
  return null;
}
