"use client";

import { useState, type CSSProperties } from "react";
import { useT } from "@/components/TeamLanguage";

/** Auf dem Handy beginnt die laufende Woche mit dem heutigen Tag. Die Tage davor holt ein Knopf dazu. */
export function FromToday({ hasPast, className, style, children }: { hasPast: boolean; className: string; style: CSSProperties; children: React.ReactNode }) {
  const t = useT();
  const [all, setAll] = useState(false);
  return (
    <>
      {hasPast && !all && (
        <button type="button" className="link w-full px-5 pt-3 text-left text-sm lg:hidden" onClick={() => setAll(true)}>
          {t("Auch die Tage davor zeigen", "Show previous days too")}
        </button>
      )}
      <div className={`${className} ${all ? "" : "from-today"}`} style={style}>{children}</div>
    </>
  );
}
