"use client";

import { useT } from "@/components/TeamLanguage";
import { useInstall } from "./install";

/** Wo der Browser es erlaubt, reicht ein Knopf. Sonst steht hier, wie es von Hand geht. */
export function InstallApp() {
  const t = useT();
  const install = useInstall();
  if (install) {
    return (
      <button type="button" className="btn" onClick={install}>
        {t("App installieren", "Install app")}
      </button>
    );
  }
  return (
    <dl className="space-y-3 text-sm">
      <Way device={t("iPhone und iPad", "iPhone and iPad")}>
        {t("Öffne diese Seite in Safari, tippe auf „Teilen“ und dann auf „Zum Home-Bildschirm“. Beim ersten Öffnen meldest du dich noch einmal an.", "Open this page in Safari, tap “Share” and then “Add to Home Screen”. You will need to sign in again when you first open it.")}
      </Way>
      <Way device="Android">{t("Öffne diese Seite in Chrome, tippe auf das Menü mit den drei Punkten und dann auf „Zum Startbildschirm hinzufügen“.", "Open this page in Chrome, tap the three-dot menu and then “Add to Home screen”.")}</Way>
      <Way device={t("Computer", "Computer")}>{t("In Chrome und Edge steht rechts in der Adressleiste ein Symbol zum Installieren.", "In Chrome and Edge, there is an install icon on the right of the address bar.")}</Way>
    </dl>
  );
}

function Way({ device, children }: { device: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="font-semibold">{device}</dt>
      <dd className="text-soft">{children}</dd>
    </div>
  );
}
