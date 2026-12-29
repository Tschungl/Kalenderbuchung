"use client";

import { useEffect, useId, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { useZoneOptions } from "@/components/ui/ZoneOptions";
import { formatTime } from "@/lib/zone";
import { useTexts } from "./VoiceProvider";

/** Zeitzone mit der dortigen Uhrzeit, daran erkennt man die richtige am schnellsten */
export function TimeZoneSelect({ value, now: loadedAt, onChange }: { value: string; now: number; onChange: (timeZone: string) => void }) {
  const id = useId();
  const tx = useTexts();
  const { options, open } = useZoneOptions(value, tx.locale);
  const [now, setNow] = useState(loadedAt);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="mt-5 flex min-h-8 items-center gap-2 text-sm text-soft">
      <Icon name="globe" className="h-4 w-4" />
      <label htmlFor={id} className="sr-only">{tx.yourTimeZone}</label>
      <span className="relative min-w-0">
        <select
          id={id}
          value={value}
          onPointerDown={open}
          onFocus={open}
          onChange={(e) => onChange(e.target.value)}
          className="max-w-full cursor-pointer appearance-none rounded bg-surface py-1 pr-6 font-medium text-ink"
        >
          {options}
        </select>
        <Icon name="down" className="pointer-events-none absolute right-1 top-1/2 h-4 w-4 -translate-y-1/2" />
      </span>
      <span className="whitespace-nowrap text-muted">{tx.now(formatTime(now, value))}</span>
    </div>
  );
}
