"use client";

import { useMemo, useState } from "react";
import { zoneGroups, zoneName } from "@/lib/zoneNames";

/**
 * Einträge für eine Zeitzonen-Auswahl. Über 400 Zonen: Sie kommen erst dazu, wenn jemand die Auswahl öffnet.
 * `open` gehört als onPointerDown und onFocus an das <select>.
 */
export function useZoneOptions(value: string) {
  const [opened, setOpened] = useState(false);
  const groups = useMemo(() => (opened ? zoneGroups(value) : null), [opened, value]);
  const options = groups ? (
    groups.map((g) => (
      <optgroup key={g.label} label={g.label}>
        {g.zones.map((z) => <option key={z} value={z}>{zoneName(z)}</option>)}
      </optgroup>
    ))
  ) : (
    <option value={value}>{zoneName(value)}</option>
  );
  return { options, open: () => setOpened(true) };
}
