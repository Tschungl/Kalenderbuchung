"use client";

import { useId, useMemo } from "react";
import { Icon } from "@/components/ui/Icon";

export function TimeZoneSelect({ label, value, onChange }: { label: string; value: string | null; onChange: (timeZone: string) => void }) {
  const id = useId();
  const zones = useMemo(() => {
    if (!value) return [];
    const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
    return all.includes(value) ? all : [value, ...all];
  }, [value]);
  return (
    <div className="mt-5 flex min-h-8 items-center gap-2 text-sm text-soft">
      <Icon name="globe" className="h-4 w-4" />
      <label htmlFor={id} className="sr-only">{label}</label>
      {value && (
        <select
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="max-w-full cursor-pointer rounded bg-surface py-1 font-medium text-ink"
        >
          {zones.map((z) => (
            <option key={z} value={z}>{z.replaceAll("_", " ")}</option>
          ))}
        </select>
      )}
    </div>
  );
}
