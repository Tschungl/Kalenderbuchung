"use client";

/** Fehlerseite für Buchungsseiten; das Dashboard hat eine eigene. */
export default function PageError({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="app mx-auto max-w-lg px-6 py-24">
      <h1 className="text-3xl font-bold tracking-tight">Diese Seite konnte nicht geladen werden</h1>
      <p className="mt-4 text-soft">Bitte noch einmal versuchen. Schon gebuchte Termine sind davon nicht betroffen.</p>
      <button type="button" className="btn mt-6" onClick={reset}>Erneut laden</button>
    </main>
  );
}
