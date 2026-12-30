import type { Booking, SchedulingMode } from "@prisma/client";
import { RequestAnswer } from "@/components/RequestAnswer";
import { Icon } from "@/components/ui/Icon";
import { WarmLink } from "@/components/ui/WarmLink";
import { appUrl } from "@/lib/appUrl";
import { statusLabel } from "@/lib/bookingStatus";
import { formatDay } from "@/lib/calendarGrid";
import { nowMs } from "@/lib/clock";
import { hasOneHost } from "@/lib/handover";
import { answersBesides, readAnswers } from "@/lib/intake";
import { formatDateTime } from "@/lib/mail";
import { phoneLink } from "@/lib/phone";
import { LANGUAGES } from "@/lib/texts/voice";
import { dayInZone, formatTime } from "@/lib/zone";
import { BookingMenu } from "./BookingMenu";
import { GoneEntry } from "./GoneEntry";

type RowBooking = Pick<
  Booking,
  | "id" | "hostId" | "manageToken" | "approvalToken" | "startTime" | "endTime" | "createdAt" | "status" | "closedBy" | "meetingUrl" | "notes" | "cancelReason"
  | "intakeAnswers" | "anonymizedAt" | "language" | "calendarGoneAt" | "coHostIds" | "noShowAt"
> & {
  eventType: { title: string; mode: SchedulingMode };
  host: { name: string | null; email: string | null };
  enteredBy: { name: string | null; email: string | null } | null;
  attendees: { id: string; name: string; email: string | null; phone: string | null; isGuest: boolean }[];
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

type RowOptions = {
  /** Gastgeber und alle Angaben zeigen */
  details?: boolean;
  /** Darf bestätigt, verschoben und abgesagt werden */
  editable?: boolean;
  /** Alle Termine gehören derselben Person, deren Name schon oben auf der Seite steht */
  oneCustomer?: boolean;
  /** Diese Person ist allein im Team. Ihre Termine kann niemand übernehmen. */
  loneHost?: string;
};

/** Ein Termin in einer Liste */
export function BookingRow({ booking: b, timeZone, details, editable, oneCustomer, loneHost }: { booking: RowBooking; timeZone: string } & RowOptions) {
  const customer = b.attendees.find((a) => !a.isGuest) ?? b.attendees[0];
  const guests = b.attendees.filter((a) => a.isGuest);
  const answers = answersBesides(customer?.phone, readAnswers(b.intakeAnswers));
  const pending = b.status === "PENDING";
  // Abgesagt, abgelehnt oder zurückgezogen
  const over = !pending && b.status !== "CONFIRMED";
  const now = nowMs();
  const upcoming = !over && b.endTime.getTime() > now;
  const begun = b.startTime.getTime() <= now;
  const changeable = editable && !begun;
  const missable = editable && begun && b.status === "CONFIRMED" && !b.anonymizedAt;
  const soon = upcoming && b.startTime.getTime() - now < SOON_MS;
  const name = customer?.name ?? (b.anonymizedAt ? "Kundendaten gelöscht" : "Ohne Teilnehmer");
  const label = `${b.eventType.title} mit ${name} am ${formatDateTime(b.startTime, timeZone)}`;
  const gone = upcoming && b.calendarGoneAt !== null;
  return (
    <div className="flex items-start gap-3 px-5 py-4">
      <div className="min-w-0 flex-1 gap-x-5 sm:flex">
        <p className={`w-28 shrink-0 tabular-nums ${over ? "text-muted line-through" : ""}`}>
          <span className="font-bold">{formatTime(b.startTime.getTime(), timeZone)}</span>
          <span className="text-muted"> – {formatTime(b.endTime.getTime(), timeZone)}</span>
        </p>
        <div className="min-w-0 flex-1">
          <p className={`[overflow-wrap:anywhere] ${customer ? "font-semibold" : ""} ${over || !customer ? "text-muted" : ""}`}>
            {oneCustomer ? b.eventType.title : name}
            {(b.status !== "CONFIRMED" || b.noShowAt) && <span className={`badge ml-2 ${pending ? "bg-warn-wash text-warn" : "bg-bad-wash text-bad"}`}>{statusLabel(b)}</span>}
            {gone && <span className="badge ml-2 bg-warn-wash text-warn">im Kalender gelöscht</span>}
          </p>
          <p className="text-sm text-muted">
            {[
              !oneCustomer && b.eventType.title,
              details && `bei ${b.host.name ?? b.host.email}`,
              guests.length > 0 && `${guests.length} ${guests.length === 1 ? "Gast" : "Gäste"}`,
            ].filter(Boolean).join(" · ")}
          </p>
          {details && customer && (
            <details className="mt-1 text-sm">
              <summary className="w-fit font-medium text-soft">Details</summary>
              <dl className="mt-2 space-y-2 border-l-2 border-line pl-3 [overflow-wrap:anywhere]">
                {oneCustomer && <Detail label="Termin für">{customer.name}</Detail>}
                {customer.email && <Detail label="E-Mail"><a className="link" href={`mailto:${customer.email}`}>{customer.email}</a></Detail>}
                {customer.phone && <Detail label="Telefon"><a className="link" href={phoneLink(customer.phone)}>{customer.phone}</a></Detail>}
                {guests.length > 0 && <Detail label="Gäste">{guests.map((g) => (g.name === g.email ? g.email : `${g.name} (${g.email})`)).join(", ")}</Detail>}
                {b.notes && <Detail label="Anliegen"><span className="whitespace-pre-line">{b.notes}</span></Detail>}
                {answers.map((a, i) => <Detail key={i} label={a.question}>{a.answer}</Detail>)}
                {b.language !== "DE" && <Detail label="Sprache">{LANGUAGES[b.language]}</Detail>}
                {b.enteredBy && <Detail label="Eingetragen von">{b.enteredBy.name ?? b.enteredBy.email}</Detail>}
                {over && b.cancelReason && <Detail label={b.status === "DECLINED" ? "Grund" : "Grund der Absage"}>{b.cancelReason}</Detail>}
                {!oneCustomer && <div><WarmLink href={`/dashboard/kunden/${customer.id}`} className="link">Alle Termine mit {customer.name}</WarmLink></div>}
              </dl>
            </details>
          )}
          {pending && changeable && <div className="mt-3"><RequestAnswer request={b} customer={name} timeZone={timeZone} /></div>}
          {gone && details && changeable && <div className="mt-3"><GoneEntry id={b.id} label={label} customer={name} /></div>}
        </div>
      </div>
      {(upcoming || missable) && (
        <div className="flex items-center gap-1">
          {soon && b.meetingUrl && (
            <a href={b.meetingUrl} target="_blank" rel="noreferrer" className="btn btn-sm">
              <Icon name="video" className="h-4 w-4" />
              Beitreten
            </a>
          )}
          <BookingMenu
            id={b.id}
            label={label}
            email={customer?.email}
            phone={customer?.phone}
            nextUrl={editable && customer ? `/dashboard/bookings/neu?kunde=${customer.id}` : undefined}
            meetingUrl={upcoming ? b.meetingUrl : undefined}
            moveUrl={changeable && !pending ? `/dashboard/bookings/${b.id}/verschieben` : undefined}
            // Mit E-Mail-Adresse hat der Kunde den Link schon bekommen
            manageUrl={changeable && customer && !customer.email ? `${appUrl()}/booking/${b.manageToken}` : undefined}
            handoverUrl={b.hostId !== loneHost && hasOneHost(b) ? `/dashboard/bookings/${b.id}/uebergeben` : undefined}
            missed={missable ? b.noShowAt !== null : undefined}
          />
        </div>
      )}
    </div>
  );
}

/** Termine nach Tagen, mit allen Angaben. `onlyHost`: Ändern lassen sich nur die eigenen dieser Person, sonst alle. */
export function BookingDays({ bookings, timeZone, onlyHost, ...options }: { bookings: RowBooking[]; timeZone: string; onlyHost?: string } & Pick<RowOptions, "oneCustomer" | "loneHost">) {
  return groupBookingsByDay(bookings, timeZone).map((g) => (
    <section key={g.day}>
      <h2 className="mb-2 text-sm font-semibold text-soft">{g.label}</h2>
      <div className="card divide-y divide-line p-0">
        {g.bookings.map((b) => (
          <BookingRow key={b.id} booking={b} timeZone={timeZone} details {...options} editable={!onlyHost || b.hostId === onlyHost || b.coHostIds.includes(onlyHost)} />
        ))}
      </div>
    </section>
  ));
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
