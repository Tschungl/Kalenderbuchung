import { unstable_rethrow } from "next/navigation";
import { ZodError } from "zod";

/** Ergebnis einer Formular-Aktion, das direkt am Formular angezeigt wird */
export type ActionState = { ok: boolean; message: string; at: number } | null;

/** Fehler, dessen Text für die Nutzer bestimmt ist */
export class UserError extends Error {}

/**
 * Macht aus einer Server-Funktion eine Formular-Aktion mit Rückmeldung.
 * Ohne das würde Next.js im Betrieb bei jedem Fehler die ganze Seite durch eine Fehlerseite ersetzen.
 * Gibt die Funktion einen Text zurück, erscheint er als Erfolgsmeldung.
 */
export function formAction<Bound extends unknown[]>(fn: (...args: [...Bound, FormData]) => Promise<string | void>) {
  return async (...args: [...Bound, ActionState, FormData]): Promise<ActionState> => {
    const formData = args[args.length - 1] as FormData;
    const bound = args.slice(0, -2) as unknown as Bound;
    try {
      const message = await fn(...bound, formData);
      return { ok: true, message: message ?? "Gespeichert", at: Date.now() };
    } catch (err) {
      unstable_rethrow(err); // Weiterleitungen durchlassen
      if (err instanceof UserError) return { ok: false, message: err.message, at: Date.now() };
      if (err instanceof ZodError) return { ok: false, message: "Bitte prüfe deine Eingaben.", at: Date.now() };
      console.error("[aktion]", err);
      return { ok: false, message: "Das hat nicht geklappt. Bitte versuche es noch einmal.", at: Date.now() };
    }
  };
}
