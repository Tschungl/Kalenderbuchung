"use client";

import type { CalendarLink } from "@/lib/calendarLinks";
import { useTexts } from "./VoiceProvider";

/** Termin in den eigenen Kalender eintragen */
export function CalendarLinks({ links, className = "" }: { links: CalendarLink[]; className?: string }) {
  return (
    <div className={`text-sm ${className}`}>
      <p className="font-semibold">{useTexts().addToCalendar}</p>
      <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
        {links.map(({ label, href }) => (
          <li key={label}>
            <a href={href} target="_blank" rel="noreferrer" className="link">{label}</a>
          </li>
        ))}
      </ul>
    </div>
  );
}
