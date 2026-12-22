"use client";

export default function DashboardError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="card max-w-lg space-y-4">
      <h1 className="text-xl font-bold">Diese Seite konnte nicht geladen werden</h1>
      <p className="text-soft">Deine Daten sind davon nicht betroffen. Versuche es noch einmal.</p>
      <button type="button" className="btn" onClick={reset}>Erneut laden</button>
    </div>
  );
}
