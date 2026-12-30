import type { ReactNode } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { Icon, type IconName } from "@/components/ui/Icon";
import { WarmLink } from "@/components/ui/WarmLink";
import { IN_CALENDAR, MAIL_LINK, type Activity } from "@/lib/activity";
import { bookingPath } from "@/lib/bookingStatus";
import { daysOf } from "@/lib/calendarGrid";
import { formatDate } from "@/lib/mail";
import { getT } from "@/lib/teamLanguage";
import { formatTime } from "@/lib/zone";

/** Ohne Konto dahinter. Alles andere kam über die REST-API. */
const SOURCES: Record<string, IconName> = { [IN_CALENDAR.de]: "calendar", [MAIL_LINK.de]: "mail" };

/** Ein Eintrag: „Anna Sommer hat den Meeting-Typ „Beratung“ geändert: Dauer“ */
function Entry({ entry: { userId, actor, who, text }, time, children }: { entry: Activity; time?: string; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3 px-5 py-3.5">
      {userId ? (
        <Avatar name={who} />
      ) : (
        <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-accent-wash text-accent-text"><Icon name={SOURCES[actor] ?? "plug"} className="h-4 w-4" /></span>
      )}
      <div className="min-w-0 flex-1 pt-1 text-sm [overflow-wrap:anywhere]">
        <p><b className="font-semibold">{who}</b> {text}</p>
        {children}
      </div>
      {time && <span className="shrink-0 pt-1 text-sm tabular-nums text-muted">{time}</span>}
    </li>
  );
}

type Props = { entries: Activity[]; timeZone: string };

/** Das Protokoll nach Tagen */
export async function ActivityDays({ entries, timeZone }: Props) {
  const t = await getT();
  return daysOf(entries, (e) => e.at, timeZone, t).map(({ day, label, items }) => (
    <section key={day}>
      <h2 className="mb-2 text-sm font-semibold text-soft">{label}</h2>
      <ul className="card divide-y divide-line p-0">
        {items.map((e) => (
          <Entry key={e.id} entry={e} time={formatTime(e.at.getTime(), timeZone)}>
            {e.bookingId && <WarmLink href={bookingPath(e.bookingId)} className="link">{t("Termin ansehen", "View appointment")}</WarmLink>}
          </Entry>
        ))}
      </ul>
    </section>
  ));
}

/** Was das Team an einem Termin geändert hat */
export async function History({ entries, timeZone }: Props) {
  const t = await getT();
  if (!entries.length) return null;
  return (
    <section>
      <h2 className="mb-2 text-sm font-semibold text-soft">{t("Verlauf", "History")}</h2>
      <ul className="card divide-y divide-line p-0">
        {entries.map((e) => (
          <Entry key={e.id} entry={e}>
            <p className="text-muted">{formatDate(e.at, timeZone, t.locale)}, {formatTime(e.at.getTime(), timeZone)}{t(" Uhr", "")}</p>
          </Entry>
        ))}
      </ul>
    </section>
  );
}
