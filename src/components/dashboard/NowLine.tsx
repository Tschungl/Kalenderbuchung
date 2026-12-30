"use client";

import { useEffect, useState } from "react";
import { minuteOfDay } from "@/lib/weekLayout";

/** Strich bei der aktuellen Uhrzeit, rückt jede Minute weiter */
export function NowLine({ now, timeZone }: { now: number; timeZone: string }) {
  const [ms, setMs] = useState(now);
  useEffect(() => {
    const timer = setInterval(() => setMs(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return <span aria-hidden className="week-now" style={{ "--start": minuteOfDay(ms, timeZone) } as React.CSSProperties} />;
}
