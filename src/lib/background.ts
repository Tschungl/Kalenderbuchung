import { after } from "next/server";

/**
 * Führt Nebenarbeiten (Mails, Webhooks) erst aus, nachdem die Antwort beim Kunden ist.
 * Außerhalb einer Anfrage (Tests, Skripte) läuft die Aufgabe sofort. Fehler werden nur protokolliert.
 */
export async function runAfterResponse(task: () => Promise<unknown>) {
  const safe = async () => {
    try {
      await task();
    } catch (err) {
      console.error("[hintergrund] Aufgabe fehlgeschlagen", err);
    }
  };
  try {
    after(safe);
  } catch {
    await safe();
  }
}
