"use client";

import { useT } from "@/components/TeamLanguage";

export default function DashboardError({ reset }: { error: Error; reset: () => void }) {
  const t = useT();
  return (
    <div className="card max-w-lg space-y-4">
      <h1 className="text-xl font-bold">{t("Diese Seite konnte nicht geladen werden", "This page could not be loaded")}</h1>
      <p className="text-soft">{t("Deine Daten sind davon nicht betroffen. Versuche es noch einmal.", "Your data is not affected. Please try again.")}</p>
      <button type="button" className="btn" onClick={reset}>{t("Erneut laden", "Reload")}</button>
    </div>
  );
}
