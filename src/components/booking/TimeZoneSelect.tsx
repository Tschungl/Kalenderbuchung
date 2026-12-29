"use client";

import { useId, useMemo, useState } from "react";
import { Icon } from "@/components/ui/Icon";

export function TimeZoneSelect({ label, value, onChange }: { label: string; value: string; onChange: (timeZone: string) => void }) {
  const id = useId();
  // Über 400 Zeitzonen: erst einfügen, wenn jemand die Auswahl öffnet
  const [opened, setOpened] = useState(false);
  const zones = useMemo(() => {
    const all = opened && typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
    return all.includes(value) ? all : [value, ...all];
  }, [opened, value]);
  const open = () => setOpened(true);
  return (
    <div className="mt-5 flex min-h-8 items-center gap-2 text-sm text-soft">
      <Icon name="globe" className="h-4 w-4" />
      <label htmlFor={id} className="sr-only">{label}</label>
      <select
        id={id}
        value={value}
        onPointerDown={open}
        onFocus={open}
        onChange={(e) => onChange(e.target.value)}
        className="max-w-full cursor-pointer rounded bg-surface py-1 font-medium text-ink"
      >
        {zones.map((z) => (
          <option key={z} value={z}>{z.replaceAll("_", " ")}</option>
        ))}
      </select>
    </div>
  );
}
