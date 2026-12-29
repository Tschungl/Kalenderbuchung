import { Icon } from "@/components/ui/Icon";
import { formatDay } from "@/lib/calendarGrid";
import { dayInZone, formatTime } from "@/lib/zone";

type RowBooking = {
  id: string;
  startTime: Date;
  endTime: Date;
  status: string;
  meetingUrl: string | null;
  notes?: string | null;
  intakeAnswers?: unknown;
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

export function BookingRow({ booking: b, timeZone, showHost, action }: { booking: RowBooking; timeZone: string; showHost?: boolean; action?: React.ReactNode }) {
  const customer = b.attendees.find((a) => !a.isGuest) ?? b.attendees[0];
  const guests = b.attendees.filter((a) => a.isGuest);
  const answers = Array.isArray(b.intakeAnswers) ? (b.intakeAnswers as { question: string; answer: string }[]) : [];
  const cancelled = b.status === "CANCELLED";
  return (
    <div className="flex flex-wrap items-start gap-x-5 gap-y-2 px-5 py-4">
      <p className={`w-28 shrink-0 tabular-nums ${cancelled ? "text-muted line-through" : ""}`}>
        <span className="font-bold">{formatTime(b.startTime.getTime(), timeZone)}</span>
        <span className="text-muted"> – {formatTime(b.endTime.getTime(), timeZone)}</span>
      </p>
      <div className="min-w-48 flex-1">
        <p className={`font-semibold ${cancelled ? "text-muted" : ""}`}>{customer?.name ?? "Ohne Teilnehmer"}</p>
        <p className="text-sm text-muted">
          {b.eventType.title}
          {showHost && ` · bei ${b.host.name ?? b.host.email}`}
          {guests.length > 0 && ` · ${guests.length} ${guests.length === 1 ? "Gast" : "Gäste"}`}
        </p>
        {(customer || b.notes || answers.length > 0) && showHost && (
          <details className="mt-1 text-sm">
            <summary className="w-fit font-medium text-soft">Details</summary>
            <dl className="mt-2 space-y-2 border-l-2 border-line pl-3">
              <Detail label="E-Mail">{customer && <a className="link" href={`mailto:${customer.email}`}>{customer.email}</a>}</Detail>
              {guests.length > 0 && <Detail label="Gäste">{guests.map((g) => (g.name === g.email ? g.email : `${g.name} (${g.email})`)).join(", ")}</Detail>}
              {b.notes && <Detail label="Anliegen"><span className="whitespace-pre-line">{b.notes}</span></Detail>}
              {answers.map((a, i) => <Detail key={i} label={a.question}>{a.answer}</Detail>)}
            </dl>
          </details>
        )}
      </div>
      <div className="flex items-center gap-2">
        {cancelled ? (
          <span className="badge bg-bad-wash text-bad">abgesagt</span>
        ) : (
          <>
            {b.meetingUrl && b.endTime > new Date() && (
              <a href={b.meetingUrl} target="_blank" rel="noreferrer" className="btn-secondary btn-sm">
                <Icon name="video" className="h-4 w-4" />
                Beitreten
              </a>
            )}
            {action}
          </>
        )}
      </div>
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
