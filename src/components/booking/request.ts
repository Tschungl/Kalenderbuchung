import { useCallback } from "react";
import { langOf } from "@/lib/texts/voice";
import { useTexts, useVoice } from "./VoiceProvider";

export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number; error: string };

/**
 * POST mit JSON. Netzfehler werden wie Serverfehler als Text zurückgegeben. Der Server erfährt, welche Sprache die
 * Seite zeigt: In ihr antwortet er, und in ihr kommen später die Mails.
 */
export function usePostJson() {
  const { noConnection, notWorked } = useTexts();
  const lang = langOf(useVoice());
  return useCallback(
    async <T>(url: string, body: unknown, fallback = notWorked): Promise<ApiResult<T>> => {
      try {
        const res = await fetch(`${url}?lang=${lang}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        const data = await res.json().catch(() => ({}));
        return res.ok ? { ok: true, data } : { ok: false, status: res.status, error: data.error ?? fallback };
      } catch {
        return { ok: false, status: 0, error: noConnection };
      }
    },
    [lang, noConnection, notWorked],
  );
}

/** Name und E-Mail können im Link zur Buchungsseite stehen, z.B. aus einem CRM: ?name=Kim&email=kim@firma.de */
export const fromLink = (field: "name" | "email") => new URLSearchParams(window.location.search).get(field)?.slice(0, 254) ?? "";
