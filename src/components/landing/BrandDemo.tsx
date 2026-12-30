"use client";

import { useState } from "react";
import { useT } from "@/components/TeamLanguage";
import { brandingStyle } from "@/lib/branding";

const COLORS = { Blau: "#1f5f7a", Grün: "#18604b", Rot: "#a83a2b", Violett: "#6a4c9c", Gelb: "#f2b72c", Schwarz: "#1d2421" };

/** Handy mit einer Buchungsseite, deren Farbe sich zum Ausprobieren wechseln lässt */
export function BrandDemo({ children }: { children: React.ReactNode }) {
  const t = useT();
  const [brandColor, setColor] = useState(COLORS.Blau);
  const { style } = brandingStyle({ brandColor, fontStyle: "sans", buttonStyle: "rounded", pageTheme: "light" });
  return (
    <div>
      <div className="mx-auto max-w-[21rem] rounded-[2.75rem] bg-[#0e1513] p-2.5 shadow-xl ring-1 ring-line-strong">
        <div className="branded h-[38.5rem] overflow-hidden rounded-[2.125rem]" style={{ ...style, minHeight: 0 }}>{children}</div>
      </div>
      <fieldset className="mt-6">
        <legend className="mx-auto text-sm text-soft">{t("Welche Farbe hat deine Firma?", "What colour is your company?")}</legend>
        <div className="mt-2 flex justify-center gap-1">
          {Object.entries(COLORS).map(([name, color]) => (
            <label key={name} title={name} className="grid h-11 w-11 cursor-pointer place-items-center rounded-full has-focus-visible:outline-2 has-focus-visible:outline-accent-text">
              <input type="radio" name="farbe" className="peer sr-only" checked={color === brandColor} onChange={() => setColor(color)} />
              <span className="h-7 w-7 rounded-full border border-ink/20 ring-ink ring-offset-2 ring-offset-ground transition-shadow peer-checked:ring-2" style={{ backgroundColor: color }} />
              <span className="sr-only">{name}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}
