import { OrgMark } from "@/components/OrgMark";
import { Icon } from "@/components/ui/Icon";
import { addMonths, formatDay, formatMonth, isoWeekday, monthGrid, monthOf } from "@/lib/calendarGrid";
import { nowMs } from "@/lib/clock";
import { pageTexts } from "@/lib/texts/page";
import type { T } from "@/lib/texts/team";
import { voiceOf } from "@/lib/texts/voice";
import { dayInZone } from "@/lib/zone";

/** Verkleinerte Buchungsseite als Bild für die Startseite, immer mit dem nächsten Monat */
export function PhonePage({ t }: { t: T }) {
  const tx = pageTexts(voiceOf(t.language, "SIE"));
  const month = addMonths(monthOf(dayInZone(nowMs(), "Europe/Berlin")), 1);
  const days = monthGrid(month);
  const workdays = days.filter((day) => day && Number(isoWeekday(day)) < 6) as string[];
  const chosen = workdays[7];
  // Volle Deckkraft, weil belegte Tage hier Text sind und keine gesperrten Knöpfe: Den müssen alle lesen können
  const cell = { height: "2.125rem", opacity: 1 };
  return (
    <div aria-hidden="true" className="flex h-full flex-col">
      <div className="bg-accent px-5 pb-5 pt-7 text-on-accent">
        <OrgMark name={t("Praxis am Park", "Park Practice")} logoUrl={null} inverted />
        <p className="mt-4 text-2xl font-bold tracking-tight">{t("Erstgespräch", "Introductory call")}</p>
        <p className="mt-2 flex gap-4 text-sm font-medium">
          <span className="flex items-center gap-1.5"><Icon name="clock" className="h-4 w-4" />{tx.minutes(30)}</span>
          <span className="flex items-center gap-1.5"><Icon name="video" className="h-4 w-4" />{tx.location.GOOGLE_MEET}</span>
        </p>
      </div>
      <div className="grow bg-surface p-5">
        <p className="font-semibold">{formatMonth(month, tx.locale)}</p>
        <div className="mt-2 grid grid-cols-7 gap-1 text-center">
          {tx.weekdays.map((name) => <span key={name} className="text-xs font-medium text-muted">{name}</span>)}
          {days.map((day, i) =>
            day ? (
              <span key={day} className={`day-btn ${workdays.includes(day) && i % 9 !== 4 ? "is-free" : ""} ${day === chosen ? "is-selected" : ""}`} style={cell}>
                {Number(day.slice(8))}
              </span>
            ) : (
              <span key={i} />
            ),
          )}
        </div>
        <p className="mt-4 text-sm font-semibold">{formatDay(chosen, tx.locale)}</p>
        <div className="mt-2 grid grid-cols-3 gap-2 text-center text-sm">
          {["09:00", "09:30", "11:00", "13:30", "14:00", "16:30"].map((time) => (
            <span key={time} className="slot-btn grid place-content-center">{time}</span>
          ))}
        </div>
      </div>
    </div>
  );
}
