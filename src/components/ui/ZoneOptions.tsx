"use client";

import { useMemo, useState } from "react";
import type { Locale } from "@/lib/texts/voice";
import { zoneGroups, zoneName } from "@/lib/zoneNames";

/**
 * Einträge für eine Zeitzonen-Auswahl. Über 400 Zonen: Sie kommen erst dazu, wenn jemand die Auswahl öffnet.
 * `open` gehört als onPointerDown und onFocus an das <select>.
 */
export function useZoneOptions(value: string, locale: Locale = "de-DE") {
  const [opened, setOpened] = useState(false);
  const groups = useMemo(() => (opened ? zoneGroups(value, locale) : null), [opened, value, locale]);
  const options = groups ? (
    groups.map((g) => (
      <optgroup key={g.label} label={g.label}>
        {g.zones.map((z) => <option key={z} value={z}>{zoneName(z, locale)}</option>)}
      </optgroup>
    ))
  ) : (
    <option value={value}>{zoneName(value, locale)}</option>
  );
  return { options, open: () => setOpened(true) };
}
