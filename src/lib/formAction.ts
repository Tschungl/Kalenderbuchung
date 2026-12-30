import { unstable_rethrow } from "next/navigation";
import { ZodError } from "zod";
import { storable } from "@/lib/security/input";

/** Ergebnis einer Formular-Aktion, das direkt am Formular angezeigt wird */
export type ActionState = { ok: boolean; message: string; at: number } | null;

/** Fehler, dessen Text für die Nutzer bestimmt ist */
export class UserError extends Error {}

/** Zeilenumbrüche verschickt der Browser als zwei Zeichen, im Feld zählen sie als eins. Ein ausgereizter Text wäre sonst zu lang. */
const asTyped = (text: string) => storable(text).replaceAll("\r\n", "\n");

/** Alles kommt vom Browser, auch was mit `.bind` an der Aktion hängt, z.B. die Kennung eines Eintrags. */
function checked<Bound extends string[]>(args: [...Bound, ActionState, FormData]): [...Bound, FormData] {
  const bound = args.slice(0, -2) as unknown[];
  const sent = args.at(-1);
  // Ein Objekt wie { startsWith: "a" } würde in einer Datenbankabfrage zum Suchfilter und fände fremde Einträge
  if (!(sent instanceof FormData) || bound.some((value) => typeof value !== "string")) throw new Error("Unerwartete Angaben");
  const formData = new FormData();
  for (const [name, value] of sent) formData.append(name, typeof value === "string" ? asTyped(value) : value);
  return [...(bound as string[]).map(storable), formData] as unknown as [...Bound, FormData];
}

/**
 * Macht aus einer Server-Funktion eine Formular-Aktion mit Rückmeldung.
 * Ohne das würde Next.js im Betrieb bei jedem Fehler die ganze Seite durch eine Fehlerseite ersetzen.
 * Gibt die Funktion einen Text zurück, erscheint er als Erfolgsmeldung.
 */
export function formAction<Bound extends string[]>(fn: (...args: [...Bound, FormData]) => Promise<string | void>) {
  return async (...args: [...Bound, ActionState, FormData]): Promise<ActionState> => {
    try {
      const message = await fn(...checked<Bound>(args));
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
