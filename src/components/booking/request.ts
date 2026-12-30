import { useCallback } from "react";
import { langOf } from "@/lib/texts/voice";
import { useTexts, useVoice } from "./VoiceProvider";

/** `status` 0: Von der App kam keine Antwort. Ob die Anfrage bei ihr ankam, ist offen. */
export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number; error: string };

/** Bleibt die Antwort aus, versucht es der Browser nach diesen Pausen von selbst noch einmal */
const RETRY_AFTER_MS = [1000, 3000, 6000];
/** Länger wartet er auf eine Antwort nicht, zum Beispiel wenn das Handy gerade vom WLAN ins Mobilfunknetz wechselt */
const ANSWER_WITHIN_MS = 25_000;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * POST mit JSON. Netzfehler werden wie Serverfehler als Text zurückgegeben. Der Server erfährt, welche Sprache die
 * Seite zeigt: In ihr antwortet er, und in ihr kommen später die Mails. `repeatable`: Die Anfrage darf mehrmals ankommen,
 * ohne dass etwas doppelt geschieht. Dann überbrückt der Browser kurze Aussetzer von Netz und Server selbst.
 */
export function usePostJson() {
  const { noConnection, notWorked } = useTexts();
  const lang = langOf(useVoice());
  return useCallback(
    async <T>(url: string, body: unknown, fallback = notWorked, repeatable = false): Promise<ApiResult<T>> => {
      for (let tries = 0; ; tries++) {
        let reached = false;
        try {
          const res = await fetch(`${url}?lang=${lang}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
            signal: repeatable ? AbortSignal.timeout(ANSWER_WITHIN_MS) : undefined,
          });
          const data = await res.json().catch(() => null);
          if (res.ok && data) return { ok: true, data };
          if (!res.ok && (data || res.status < 502)) return { ok: false, status: res.status, error: data?.error ?? fallback };
          // Startet die App gerade neu, antwortet an ihrer Stelle nur der Proxy davor, und zwar ohne JSON
          reached = true;
        } catch {
          // Keine Verbindung
        }
        if (!repeatable || tries >= RETRY_AFTER_MS.length) return { ok: false, status: 0, error: reached ? fallback : noConnection };
        await pause(RETRY_AFTER_MS[tries]);
      }
    },
    [lang, noConnection, notWorked],
  );
}

/** Zufällige Kennung, an der der Server eine wiederholte Anfrage erkennt. `crypto.randomUUID` gibt es nur mit HTTPS. */
export const newRequestKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");

/** Name und E-Mail können im Link zur Buchungsseite stehen, z.B. aus einem CRM: ?name=Kim&email=kim@firma.de */
export const fromLink = (field: "name" | "email") => new URLSearchParams(window.location.search).get(field)?.slice(0, 254) ?? "";
