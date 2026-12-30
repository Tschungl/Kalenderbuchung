"use client";

import { useInstall } from "./install";

/** Wo der Browser es erlaubt, reicht ein Knopf. Sonst steht hier, wie es von Hand geht. */
export function InstallApp() {
  const install = useInstall();
  if (install) {
    return (
      <button type="button" className="btn" onClick={install}>
        App installieren
      </button>
    );
  }
  return (
    <dl className="space-y-3 text-sm">
      <Way device="iPhone und iPad">
        Öffne diese Seite in Safari, tippe auf „Teilen“ und dann auf „Zum Home-Bildschirm“. Beim ersten Öffnen meldest du dich noch einmal an.
      </Way>
      <Way device="Android">Öffne diese Seite in Chrome, tippe auf das Menü mit den drei Punkten und dann auf „Zum Startbildschirm hinzufügen“.</Way>
      <Way device="Computer">In Chrome und Edge steht rechts in der Adressleiste ein Symbol zum Installieren.</Way>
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
