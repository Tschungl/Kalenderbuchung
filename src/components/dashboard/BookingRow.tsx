import type { Booking, SchedulingMode } from "@prisma/client";
import { RequestAnswer } from "@/components/RequestAnswer";
import { Icon } from "@/components/ui/Icon";
import { WarmLink } from "@/components/ui/WarmLink";
import { appUrl } from "@/lib/appUrl";
import { bookingPath, statusLabel } from "@/lib/bookingStatus";
import { formatDay } from "@/lib/calendarGrid";
import { nowMs } from "@/lib/clock";
import { groupPath } from "@/lib/group";
import { hasOneHost } from "@/lib/handover";
import { answersBesides, readAnswers } from "@/lib/intake";
import { formatDateTime } from "@/lib/mail";
import { phoneLink } from "@/lib/phone";
import { seatsText } from "@/lib/seats";
import { LANGUAGES } from "@/lib/texts/voice";
import { dayInZone, formatTime } from "@/lib/zone";
import { BookingMenu } from "./BookingMenu";
import { GoneEntry } from "./GoneEntry";

type RowBooking = Pick<
  Booking,
  | "id" | "hostId" | "manageToken" | "approvalToken" | "startTime" | "endTime" | "createdAt" | "status" | "closedBy" | "meetingUrl" | "notes" | "cancelReason"
  | "intakeAnswers" | "anonymizedAt" | "language" | "calendarGoneAt" | "coHostIds" | "noShowAt" | "groupId" | "seriesId"
> & {
  /** Siehe Appointment: Die Zeile steht für einen ganzen Gruppentermin mit so vielen belegten Plätzen */
  taken?: number;
  eventType: { title: string; mode: SchedulingMode; seats: number };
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
  /** Gastgeber, Anliegen und auf breiten Bildschirmen die Kontaktdaten zeigen */
  details?: boolean;
  /** Darf bestätigt, verschoben und abgesagt werden */
  editable?: boolean;
  /** Alle Termine gehören derselben Person, deren Name schon oben auf der Seite steht */
  oneCustomer?: boolean;
  /** Alle Zeilen gehören zum selben Gruppentermin, dessen Titel und Zeit schon oben auf der Seite stehen */
  oneGroup?: boolean;
  /** Diese Person ist allein im Team. Ihre Termine kann niemand übernehmen. */
  loneHost?: string;
};

type RowProps = { booking: RowBooking; timeZone: string } & RowOptions;

/** Ein Termin in einer Liste */
export const BookingRow = (props: RowProps) => (props.booking.taken === undefined ? <SingleRow {...props} /> : <GroupRow {...props} taken={props.booking.taken} />);

/** Ein Gruppentermin mit allen, die kommen. Ihre Namen stehen auf seiner eigenen Seite. */
function GroupRow({ booking: b, taken, timeZone, details, editable, loneHost }: RowProps & { taken: number }) {
  const { title, seats } = b.eventType;
  const id = b.groupId!;
  const over = taken === 0;
  const now = nowMs();
  const upcoming = !over && b.endTime.getTime() > now;
  const changeable = editable && b.startTime.getTime() > now;
  const label = `${title} am ${formatDateTime(b.startTime, timeZone)}`;
  const gone = upcoming && b.calendarGoneAt !== null;
  return (
    <div className="flex items-start gap-3 px-5 py-4">
      <div className="min-w-0 flex-1 gap-x-5 sm:flex">
        <Times booking={b} timeZone={timeZone} over={over} />
        <div className="min-w-0 flex-1">
          <p className={`font-semibold [overflow-wrap:anywhere] ${over ? "text-muted" : ""}`}>
            <WarmLink href={groupPath(id)} className="hover:underline">{title}</WarmLink>
            <span className="badge ml-2 bg-accent-wash text-accent-text">Gruppe</span>
            {over && <span className="badge ml-2 bg-bad-wash text-bad">abgesagt</span>}
            {gone && <span className="badge ml-2 bg-warn-wash text-warn">im Kalender gelöscht</span>}
          </p>
          <p className="text-sm text-muted">
            {[!over && `${seatsText(seats, taken)} Plätzen belegt`, details && `bei ${b.host.name ?? b.host.email}`].filter(Boolean).join(" · ")}
          </p>
          {gone && details && changeable && <div className="mt-3"><GoneEntry id={id} label={label} who="Die Teilnehmer" scope="group" /></div>}
        </div>
      </div>
      {upcoming && (
        <div className="flex items-center gap-1">
          <JoinVideo booking={b} now={now} />
          <BookingMenu id={id} label={label} scope="group" {...groupLinks(b, { changeable, loneHost })} />
        </div>
      )}
    </div>
  );
}

/** Was sich mit einem Gruppentermin als Ganzem tun lässt */
export function groupLinks(b: Pick<RowBooking, "groupId" | "hostId" | "coHostIds" | "eventType" | "meetingUrl">, { changeable, loneHost }: { changeable?: boolean; loneHost?: string }) {
  const path = `/dashboard/bookings/${b.groupId}`;
  return {
    meetingUrl: b.meetingUrl,
    moveUrl: changeable ? `${path}/verschieben` : undefined,
    handoverUrl: changeable && b.hostId !== loneHost && hasOneHost(b) ? `${path}/uebergeben` : undefined,
  };
}

const Times = ({ booking: { startTime, endTime }, timeZone, over }: { booking: { startTime: Date; endTime: Date }; timeZone: string; over: boolean }) => (
  <p className={`w-28 shrink-0 tabular-nums ${over ? "text-muted line-through" : ""}`}>
    <span className="font-bold">{formatTime(startTime.getTime(), timeZone)}</span>
    <span className="text-muted"> – {formatTime(endTime.getTime(), timeZone)}</span>
  </p>
);

/** Kurz vor dem Beginn und währenddessen steht der Weg zur Videokonferenz gleich in der Zeile */
const JoinVideo = ({ booking: { startTime, meetingUrl }, now }: { booking: { startTime: Date; meetingUrl: string | null }; now: number }) =>
  meetingUrl && startTime.getTime() - now < SOON_MS ? (
    <a href={meetingUrl} target="_blank" rel="noreferrer" className="btn btn-sm">
      <Icon name="video" className="h-4 w-4" />
      Beitreten
    </a>
  ) : null;

/** Was sich aus einer Buchung für ihre Anzeige ergibt. `editable`: Die angemeldete Person darf sie ändern. */
export function readBooking(b: RowBooking, { timeZone, editable }: { timeZone: string; editable?: boolean }) {
  const customer = b.attendees.find((a) => !a.isGuest) ?? b.attendees[0];
  const pending = b.status === "PENDING";
  // Abgesagt, abgelehnt oder zurückgezogen
  const over = !pending && b.status !== "CONFIRMED";
  const now = nowMs();
  const upcoming = !over && b.endTime.getTime() > now;
  const begun = b.startTime.getTime() <= now;
  const name = customer?.name ?? (b.anonymizedAt ? "Kundendaten gelöscht" : "Ohne Teilnehmer");
  return {
    now,
    customer,
    name,
    guests: b.attendees.filter((a) => a.isGuest),
    answers: answersBesides(customer?.phone, readAnswers(b.intakeAnswers)),
    pending,
    over,
    upcoming,
    changeable: !!editable && !begun && !over,
    /** Lässt sich als nicht erschienen vermerken */
    missable: !!editable && begun && b.status === "CONFIRMED" && !b.anonymizedAt,
    gone: upcoming && b.calendarGoneAt !== null,
    label: `${b.eventType.title} mit ${name} am ${formatDateTime(b.startTime, timeZone)}`,
    customerPath: customer && `/dashboard/kunden/${customer.id}`,
  };
}
type ReadBooking = ReturnType<typeof readBooking>;

/** Wie es um den Termin steht, wenn er nicht einfach gebucht ist */
export function StatusBadges({ booking: b, info: { pending, gone } }: { booking: RowBooking; info: ReadBooking }) {
  return (
    <>
      {(b.status !== "CONFIRMED" || b.noShowAt) && <span className={`badge ml-2 ${pending ? "bg-warn-wash text-warn" : "bg-bad-wash text-bad"}`}>{statusLabel(b)}</span>}
      {gone && <span className="badge ml-2 bg-warn-wash text-warn">im Kalender gelöscht</span>}
    </>
  );
}

/** Alles, was über den Kunden und sein Anliegen bekannt ist. In einer Teilnehmerliste steht das Wichtigste schon in der Zeile. */
export function CustomerFacts({ booking: b, info: { customer, guests, answers, over }, inList }: { booking: RowBooking; info: ReadBooking; inList?: boolean }) {
  return (
    <>
      {customer?.email && !inList && <Detail label="E-Mail"><a className="link" href={`mailto:${customer.email}`}>{customer.email}</a></Detail>}
      {customer?.phone && !inList && <Detail label="Telefon"><a className="link" href={phoneLink(customer.phone)}>{customer.phone}</a></Detail>}
      {guests.length > 0 && <Detail label="Gäste">{guests.map((g) => (g.name === g.email ? g.email : `${g.name} (${g.email})`)).join(", ")}</Detail>}
      {b.notes && <Detail label="Anliegen"><span className="whitespace-pre-line">{b.notes}</span></Detail>}
      {answers.map((a, i) => <Detail key={i} label={a.question}>{a.answer}</Detail>)}
      {b.language !== "DE" && <Detail label="Sprache">{LANGUAGES[b.language]}</Detail>}
      {b.enteredBy && <Detail label="Eingetragen von">{b.enteredBy.name ?? b.enteredBy.email}</Detail>}
      {over && b.cancelReason && <Detail label={b.status === "DECLINED" ? "Grund" : "Grund der Absage"}>{b.cancelReason}</Detail>}
    </>
  );
}

/** Beitreten und das Menü mit allem, was sich mit der Buchung tun lässt */
export function BookingActions({ booking: b, info, editable, oneGroup, loneHost }: { booking: RowBooking; info: ReadBooking } & Pick<RowOptions, "editable" | "oneGroup" | "loneHost">) {
  const { customer, upcoming, missable, changeable, pending, now, label } = info;
  if (!upcoming && !missable) return null;
  return (
    <div className="flex items-center gap-1">
      {upcoming && !oneGroup && <JoinVideo booking={b} now={now} />}
      <BookingMenu
        id={b.id}
        label={label}
        email={customer?.email}
        phone={customer?.phone}
        scope={b.groupId ? "seat" : undefined}
        inSeries={b.seriesId !== null}
        nextUrl={editable && customer ? `/dashboard/bookings/neu?kunde=${customer.id}` : undefined}
        meetingUrl={upcoming && !oneGroup ? b.meetingUrl : undefined}
        moveUrl={changeable && !pending ? `${bookingPath(b.id)}/verschieben` : undefined}
        // Mit E-Mail-Adresse hat der Kunde den Link schon bekommen
        manageUrl={changeable && customer && !customer.email ? `${appUrl()}/booking/${b.manageToken}` : undefined}
        handoverUrl={!b.groupId && b.hostId !== loneHost && hasOneHost(b) ? `${bookingPath(b.id)}/uebergeben` : undefined}
        missed={missable ? b.noShowAt !== null : undefined}
      />
    </div>
  );
}

/** Worum es geht, in einem Satz für die Liste. Der ganze Text steht auf der Seite des Termins. */
function gist(b: RowBooking, { over, answers }: ReadBooking) {
  const parts = [over && b.cancelReason && `Grund: ${b.cancelReason}`, b.notes, ...answers.map((a) => `${a.question}${/[.:!?]$/.test(a.question) ? "" : ":"} ${a.answer}`)];
  return Array.from(parts.filter(Boolean).join(" · ").slice(0, 400)).slice(0, 240).join("");
}

/** Die Buchung eines Kunden, auch wenn sie zu einem Gruppentermin gehört */
function SingleRow({ booking: b, timeZone, details, editable, oneCustomer, oneGroup, loneHost }: RowProps) {
  const info = readBooking(b, { timeZone, editable });
  const { customer, name, guests, answers, pending, over, changeable, gone, label, customerPath } = info;
  const told = !!(b.notes || answers.length || b.language !== "DE" || b.enteredBy || (over && b.cancelReason));
  const about = details && !oneGroup && gist(b, info);
  return (
    <div className="flex items-start gap-3 px-5 py-4">
      <div className="min-w-0 flex-1 gap-x-5 sm:flex">
        {!oneGroup && <Times booking={b} timeZone={timeZone} over={over} />}
        <div className="min-w-0 flex-1">
          <p className={`[overflow-wrap:anywhere] ${customer ? "font-semibold" : ""} ${over || !customer ? "text-muted" : ""}`}>
            {oneGroup && !customerPath ? name : (
              <WarmLink href={oneGroup ? customerPath! : b.groupId ? groupPath(b.groupId) : bookingPath(b.id)} className="hover:underline">{oneCustomer ? b.eventType.title : name}</WarmLink>
            )}
            <StatusBadges booking={b} info={info} />
          </p>
          {oneGroup ? (
            <p className="flex flex-wrap gap-x-4 text-sm text-muted [overflow-wrap:anywhere]">
              {customer?.email && <a className="link py-0.5" href={`mailto:${customer.email}`}>{customer.email}</a>}
              {customer?.phone && <a className="link py-0.5" href={phoneLink(customer.phone)}>{customer.phone}</a>}
              {guests.length > 0 && <span className="py-0.5">mit {guests.map((g) => g.name).join(", ")}</span>}
            </p>
          ) : (
            <p className="text-sm text-muted">
              {[
                !oneCustomer && b.eventType.title,
                details && `bei ${b.host.name ?? b.host.email}`,
                b.groupId && "Gruppe",
                b.seriesId && "Serie",
                guests.length > 0 && `${guests.length} ${guests.length === 1 ? "Gast" : "Gäste"}`,
              ].filter(Boolean).join(" · ")}
            </p>
          )}
          {about && <p className={`mt-1 text-sm text-soft [overflow-wrap:anywhere] ${pending ? "line-clamp-4" : "line-clamp-1"}`}>{about}</p>}
          {details && oneGroup && customer && told && (
            <details className="mt-1 text-sm">
              <summary className="w-fit font-medium text-soft">Details</summary>
              <dl className="mt-2 space-y-2 border-l-2 border-line pl-3 [overflow-wrap:anywhere]">
                <CustomerFacts booking={b} info={info} inList />
              </dl>
            </details>
          )}
          {pending && changeable && <div className="mt-3"><RequestAnswer request={b} customer={name} timeZone={timeZone} /></div>}
          {gone && details && changeable && !oneGroup && (
            <div className="mt-3">
              {b.groupId ? <GoneEntry id={b.groupId} label={`${b.eventType.title} am ${formatDateTime(b.startTime, timeZone)}`} who="Die Teilnehmer" scope="group" /> : <GoneEntry id={b.id} label={label} who={name} />}
            </div>
          )}
        </div>
        {details && !oneGroup && !oneCustomer && (
          <p className="w-60 shrink-0 text-sm text-muted max-lg:hidden">
            {customer?.email && <a className="block truncate hover:underline" href={`mailto:${customer.email}`}>{customer.email}</a>}
            {customer?.phone && <a className="block truncate hover:underline" href={phoneLink(customer.phone)}>{customer.phone}</a>}
          </p>
        )}
      </div>
      <BookingActions booking={b} info={info} editable={editable} oneGroup={oneGroup} loneHost={loneHost} />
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

export function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
