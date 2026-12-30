"use client";

import Link from "next/link";
import { useState } from "react";
import { useT } from "@/components/TeamLanguage";
import { instantInZone } from "@/lib/zone";

const STEP_MIN = 30;

type Props = {
  day: string;
  /** Erste volle Stunde des Stundenplans und wie viele er zeigt */
  from: number;
  hours: number;
  timeZone: string;
  now: number;
  /** Für wen der Termin eingetragen wird */
  host: string;
};

/**
 * Freie Fläche im Stundenplan: Ein Klick öffnet das Formular für einen neuen Termin zu dieser Zeit. Das ist nur eine
 * Abkürzung für die Maus. Mit Tastatur und Vorleseprogramm geht es über „Termin eintragen“ oben auf der Seite.
 */
export function FreeSpace({ day, from, hours, timeZone, now, host }: Props) {
  const t = useT();
  const [minute, setMinute] = useState<number>();
  const time = minute === undefined ? "" : `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
  const point = (e: React.PointerEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    const step = Math.floor(((e.clientY - box.top) / box.height) * hours * (60 / STEP_MIN));
    setMinute(from * 60 + Math.min(Math.max(step, 0), hours * (60 / STEP_MIN) - 1) * STEP_MIN);
  };
  const start = time && instantInZone(day, time, timeZone);
  return (
    <li aria-hidden className="week-free max-lg:hidden" onPointerMove={point} onPointerDown={point} onPointerLeave={() => setMinute(undefined)}>
      {start && start > now && (
        <Link
          href={`/dashboard/bookings/neu?${new URLSearchParams({ bei: host, start: new Date(start).toISOString() })}`}
          prefetch={false}
          tabIndex={-1}
          className="week-ghost"
          style={{ "--start": minute, "--end": minute! + STEP_MIN } as React.CSSProperties}
        >
          {t(`+ ${time} eintragen`, `+ Add at ${time}`)}
        </Link>
      )}
    </li>
  );
}
