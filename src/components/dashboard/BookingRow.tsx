import { Icon } from "@/components/ui/Icon";
import { formatDay } from "@/lib/calendarGrid";
import { nowMs } from "@/lib/clock";
import { formatDateTime } from "@/lib/mail";
import { dayInZone, formatTime } from "@/lib/zone";
import { BookingMenu } from "./BookingMenu";

type RowBooking = {
  id: string;
  manageToken: string;
  startTime: Date;
  endTime: Date;
  status: string;
  meetingUrl: string | null;
  notes: string | null;
  cancelReason: string | null;
  intakeAnswers: unknown;
  eventType: { title: string };
  host: { name: string | null; email: string | null };
  attendees: { name: string; email: string; isGuest: boolean }[];
};

const DAY_MS = 86_400_000;

export function groupBookingsByDay<T extends { startTime: Date }>(bookings: T[], timeZone: string) {
  const today = dayInZone(Date.now(), timeZone);
  const tomorrow = dayInZone(Date.now() + DAY_MS, timeZone);
  const groups: { day: string; label: string; bookings: T[] }[] = [];
  for (const b of bookings) {
    const day = dayInZone(b.startTime.getTime(), timeZone);
    let group = groups[groups.length - 1];
    if (group?.day !== day) {
      const prefix = day === today ? "Heute, " : day === tomorrow ? "Morgen, " : "";
      const year = day.slice(0, 4) !== today.slice(0, 4) ? ` ${day.slice(0, 4)}` : "";
      group = { day, label: prefix + formatDay(day) + year, bookings: [] };
      groups.push(group);
    }
    group.bookings.push(b);
  }
  return groups;
}

const SOON_MS = 60 * 60_000;

/** Ein Termin in einer Liste. `details`: Gastgeber und alle Angaben zeigen. `editable`: darf verschoben und abgesagt werden. */
export function BookingRow({ booking: b, timeZone, details, editable }: { booking: RowBooking; timeZone: string; details?: boolean; editable?: boolean }) {
  const customer = b.attendees.find((a) => !a.isGuest) ?? b.attendees[0];
  const guests = b.attendees.filter((a) => a.isGuest);
  const answers = Array.isArray(b.intakeAnswers) ? (b.intakeAnswers as { question: string; answer: string }[]) : [];
  const cancelled = b.status === "CANCELLED";
  const now = nowMs();
  const upcoming = !cancelled && b.endTime.getTime() > now;
  const soon = upcoming && b.startTime.getTime() - now < SOON_MS;
  const name = customer?.name ?? "Ohne Teilnehmer";
  return (
    <div className="flex items-start gap-3 px-5 py-4">
      <div className="min-w-0 flex-1 gap-x-5 sm:flex">
        <p className={`w-28 shrink-0 tabular-nums ${cancelled ? "text-muted line-through" : ""}`}>
          <span className="font-bold">{formatTime(b.startTime.getTime(), timeZone)}</span>
          <span className="text-muted"> – {formatTime(b.endTime.getTime(), timeZone)}</span>
        </p>
        <div className="min-w-0 flex-1">
          <p className={`font-semibold [overflow-wrap:anywhere] ${cancelled ? "text-muted" : ""}`}>
            {name}
            {cancelled && <span className="badge ml-2 bg-bad-wash text-bad">abgesagt</span>}
          </p>
          <p className="text-sm text-muted">
            {b.eventType.title}
            {details && ` · bei ${b.host.name ?? b.host.email}`}
            {guests.length > 0 && ` · ${guests.length} ${guests.length === 1 ? "Gast" : "Gäste"}`}
          </p>
          {details && customer && (
            <details className="mt-1 text-sm">
              <summary className="w-fit font-medium text-soft">Details</summary>
              <dl className="mt-2 space-y-2 border-l-2 border-line pl-3 [overflow-wrap:anywhere]">
                <Detail label="E-Mail"><a className="link" href={`mailto:${customer.email}`}>{customer.email}</a></Detail>
                {guests.length > 0 && <Detail label="Gäste">{guests.map((g) => (g.name === g.email ? g.email : `${g.name} (${g.email})`)).join(", ")}</Detail>}
                {b.notes && <Detail label="Anliegen"><span className="whitespace-pre-line">{b.notes}</span></Detail>}
                {answers.map((a, i) => <Detail key={i} label={a.question}>{a.answer}</Detail>)}
                {cancelled && b.cancelReason && <Detail label="Grund der Absage">{b.cancelReason}</Detail>}
              </dl>
            </details>
          )}
        </div>
      </div>
      {upcoming && (
        <div className="flex items-center gap-1">
          {soon && b.meetingUrl && (
            <a href={b.meetingUrl} target="_blank" rel="noreferrer" className="btn btn-sm">
              <Icon name="video" className="h-4 w-4" />
              Beitreten
            </a>
          )}
          <BookingMenu
            id={b.id}
            label={`${b.eventType.title} mit ${name} am ${formatDateTime(b.startTime, timeZone)}`}
            email={customer?.email}
            meetingUrl={b.meetingUrl}
            moveUrl={editable && b.startTime.getTime() > now ? `/booking/${b.manageToken}/verschieben` : undefined}
          />
        </div>
      )}
    </div>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
