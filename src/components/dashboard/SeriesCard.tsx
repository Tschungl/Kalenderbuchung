import { WarmLink } from "@/components/ui/WarmLink";
import { bookingPath } from "@/lib/bookingStatus";
import { nowMs } from "@/lib/clock";
import { dateFormat } from "@/lib/format";
import { groupPath } from "@/lib/group";
import { getT } from "@/lib/teamLanguage";
import { formatTime } from "@/lib/zone";
import { CancelSeries } from "./CancelButton";

type Props = {
  /** Die festen Termine der Serie, der früheste zuerst */
  bookings: { id: string; groupId: string | null; startTime: Date }[];
  /** Auf der Seite eines Termins: dieser hier */
  current?: string;
  title: string;
  /** Beschreibt die Serie, z.B. „Beratung mit Kim“ */
  label: string;
  timeZone: string;
  editable: boolean;
};

/** Termine, die zusammen eingetragen wurden, und der Weg, den Rest auf einmal abzusagen */
export async function SeriesCard({ bookings, current, title, label, timeZone, editable }: Props) {
  const t = await getT();
  const now = nowMs();
  const day = dateFormat(t.locale, { timeZone, weekday: "short", day: "numeric", month: "long", year: "numeric" });
  // Von der Seite eines Termins aus geht es um diesen und alle danach, sonst um alle, die noch kommen
  const from = current ? bookings.findIndex((b) => b.id === current) : 0;
  const ahead = from < 0 ? [] : bookings.slice(from).filter((b) => b.startTime.getTime() > now);
  const cancellable = editable && ahead.length > 1 && (!current || ahead[0].id === current);
  return (
    <section className="card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <h2 className="section-title [overflow-wrap:anywhere]">{title}</h2>
        {cancellable && <CancelSeries id={ahead[0].id} count={ahead.length} label={label} following={!!current && from > 0} />}
      </div>
      <ol className="gap-x-8 text-sm sm:columns-2">
        {bookings.map((b) => {
          const text = `${day.format(b.startTime)}, ${formatTime(b.startTime.getTime(), timeZone)}`;
          return (
            <li key={b.id} className={`break-inside-avoid py-1 tabular-nums ${b.startTime.getTime() <= now ? "text-muted" : ""}`}>
              {b.id === current ? <span className="font-bold" aria-current="true">{text}</span> : <WarmLink href={b.groupId ? groupPath(b.groupId) : bookingPath(b.id)} className="hover:underline">{text}</WarmLink>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
