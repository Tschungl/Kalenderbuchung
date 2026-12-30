"use client";

import { useRef, useState } from "react";
import { useT } from "@/components/TeamLanguage";
import { Icon } from "@/components/ui/Icon";

const SIDE = 256;
/** Längliche Logos bekommen Rand, damit der runde Ausschnitt nichts abschneidet */
const NARROW = 0.86;

/** Zeichnet das Bild passend auf eine quadratische Fläche. So kommt nie eine riesige oder gefährliche Datei auf den Server. */
async function toSquarePng(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const width = image.naturalWidth || SIDE;
    const height = image.naturalHeight || SIDE;
    const ratio = width / height;
    const scale = (SIDE / Math.max(width, height)) * (ratio > 0.9 && ratio < 1.1 ? 1 : NARROW);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIDE;
    const pen = canvas.getContext("2d")!;
    pen.imageSmoothingQuality = "high";
    pen.drawImage(image, (SIDE - width * scale) / 2, (SIDE - height * scale) / 2, width * scale, height * scale);
    return canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Logo auswählen. Das Feld `logo` enthält das neue Bild, „entfernen“ oder nichts, wenn alles bleibt. */
export function LogoField({ logo, saved, onChange }: { logo: string | null; saved: string | null; onChange: (logo: string | null) => void }) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState(false);
  return (
    <div>
      <p className="label">{t("Logo", "Logo")}</p>
      <input type="hidden" name="logo" value={logo === saved ? "" : (logo ?? "entfernen")} />
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid h-14 w-14 place-items-center overflow-hidden rounded-full border border-line bg-white text-muted">
          {logo ? <img src={logo} alt={t("Aktuelles Logo", "Current logo")} className="h-full w-full object-cover" /> : <Icon name="brush" />}
        </span>
        <button type="button" className="btn-secondary" onClick={() => input.current?.click()}>
          {logo ? t("Anderes Bild", "Different image") : t("Bild auswählen", "Choose image")}
        </button>
        {logo && (
          <button type="button" className="btn-secondary" onClick={() => onChange(null)}>{t("Entfernen", "Remove")}</button>
        )}
        <input
          ref={input}
          type="file"
          accept="image/*"
          hidden
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            try {
              onChange(await toSquarePng(file));
              setError(false);
            } catch {
              setError(true);
            }
          }}
        />
      </div>
      {error ? (
        <p role="alert" className="hint text-bad">{t("Dieses Bild lässt sich nicht lesen. Am besten klappt es mit PNG, JPG oder SVG.", "This image can’t be read. PNG, JPG or SVG work best.")}</p>
      ) : (
        <p className="hint">{t("Erscheint rund auf der Buchungsseite und in E-Mails.", "Appears as a circle on the booking page and in emails.")}</p>
      )}
    </div>
  );
}
