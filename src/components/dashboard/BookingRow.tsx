import type { Booking, SchedulingMode } from "@prisma/client";
import { RequestAnswer } from "@/components/RequestAnswer";
import { Icon } from "@/components/ui/Icon";
import { WarmLink } from "@/components/ui/WarmLink";
import { appUrl } from "@/lib/appUrl";
import { bookingPath, statusLabel } from "@/lib/bookingStatus";
import { daysOf } from "@/lib/calendarGrid";
import { nowMs } from "@/lib/clock";
import { groupPath } from "@/lib/group";
import { hasOneHost } from "@/lib/handover";
import { answersBesides, readAnswers } from "@/lib/intake";
import { formatDateTime } from "@/lib/mail";
import { phoneLink } from "@/lib/phone";
import { seatsText } from "@/lib/seats";
import { getT } from "@/lib/teamLanguage";
import type { T } from "@/lib/texts/team";
import { LANGUAGES } from "@/lib/texts/voice";
import { formatTime } from "@/lib/zone";
import { BookingMenu } from "./BookingMenu";
import { DeclinedEntry } from "./DeclinedEntry";
import { GoneEntry } from "./GoneEntry";

type RowBooking = Pick<
  Booking,
  | "id" | "hostId" | "manageToken" | "approvalToken" | "startTime" | "endTime" | "createdAt" | "status" | "closedBy" | "meetingUrl" | "notes" | "cancelReason"
  | "intakeAnswers" | "anonymizedAt" | "language" | "calendarGoneAt" | "calendarDeclinedAt" | "coHostIds" | "noShowAt" | "groupId" | "seriesId"
> & {
  /** Siehe Appointment: Die Zeile steht für einen ganzen Gruppentermin mit so vielen belegten Plätzen */
  taken?: number;
  eventType: { title: string; mode: SchedulingMode; seats: number };
  host: { name: string | null; email: string | null };
  enteredBy: { name: string | null; email: string | null } | null;
  attendees: { id: string; name: string; email: string | null; company: string | null; phone: string | null; isGuest: boolean }[];
};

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
async function GroupRow({ booking: b, taken, timeZone, details, editable, loneHost }: RowProps & { taken: number }) {
  const t = await getT();
  const { title, seats } = b.eventType;
  const id = b.groupId!;
  const over = taken === 0;
  const now = nowMs();
  const upcoming = !over && b.endTime.getTime() > now;
  const changeable = editable && b.startTime.getTime() > now;
  const label = t(`${title} am ${formatDateTime(b.startTime, timeZone, t.locale)}`, `${title} on ${formatDateTime(b.startTime, timeZone, t.locale)}`);
  const gone = upcoming && b.calendarGoneAt !== null;
  return (
    <div className="flex items-start gap-3 px-5 py-4">
      <div className="min-w-0 flex-1 gap-x-5 sm:flex">
        <Times booking={b} timeZone={timeZone} over={over} />
        <div className="min-w-0 flex-1">
          <p className={`font-semibold [overflow-wrap:anywhere] ${over ? "text-muted" : ""}`}>
            <WarmLink href={groupPath(id)} className="hover:underline">{title}</WarmLink>
            <span className="badge ml-2 bg-accent-wash text-accent-text">{t("Gruppe", "Group")}</span>
            {over && <span className="badge ml-2 bg-bad-wash text-bad">{t("abgesagt", "cancelled")}</span>}
            {gone && <span className="badge ml-2 bg-warn-wash text-warn">{t("im Kalender gelöscht", "deleted in the calendar")}</span>}
          </p>
          <p className="text-sm text-muted">
            {[!over && t(`${seatsText(seats, taken, t)} Plätzen belegt`, `${seatsText(seats, taken, t)} places taken`), details && t(`bei ${b.host.name ?? b.host.email}`, `with ${b.host.name ?? b.host.email}`)].filter(Boolean).join(" · ")}
          </p>
          {gone && details && changeable && <div className="mt-3"><GoneEntry id={id} label={label} who={t("Die Teilnehmer", "The participants")} scope="group" /></div>}
        </div>
      </div>
      {upcoming && (
        <div className="flex items-center gap-1">
          <JoinVideo t={t} booking={b} now={now} />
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
const JoinVideo = ({ t, booking: { startTime, meetingUrl }, now }: { t: T; booking: { startTime: Date; meetingUrl: string | null }; now: number }) =>
  meetingUrl && startTime.getTime() - now < SOON_MS ? (
    <a href={meetingUrl} target="_blank" rel="noreferrer" className="btn btn-sm">
      <Icon name="video" className="h-4 w-4" />
      {t("Beitreten", "Join")}
    </a>
  ) : null;

/** Was sich aus einer Buchung für ihre Anzeige ergibt. `editable`: Die angemeldete Person darf sie ändern. */
export function readBooking(b: RowBooking, t: T, { timeZone, editable }: { timeZone: string; editable?: boolean }) {
  const customer = b.attendees.find((a) => !a.isGuest) ?? b.attendees[0];
  const pending = b.status === "PENDING";
  // Abgesagt, abgelehnt oder zurückgezogen
  const over = !pending && b.status !== "CONFIRMED";
  const now = nowMs();
  const upcoming = !over && b.endTime.getTime() > now;
  const begun = b.startTime.getTime() <= now;
  const name = customer?.name ?? (b.anonymizedAt ? t("Kundendaten gelöscht", "Customer data deleted") : t("Ohne Teilnehmer", "No participants"));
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
    /** Der Kunde hat in seinem eigenen Kalender abgesagt. Fehlt der Termin auch beim Gastgeber, geht das vor. */
    declined: upcoming && b.calendarDeclinedAt !== null && b.calendarGoneAt === null,
    label: t(`${b.eventType.title} mit ${name} am ${formatDateTime(b.startTime, timeZone, t.locale)}`, `${b.eventType.title} with ${name} on ${formatDateTime(b.startTime, timeZone, t.locale)}`),
    customerPath: customer && `/dashboard/kunden/${customer.id}`,
  };
}
type ReadBooking = ReturnType<typeof readBooking>;

/** Wie es um den Termin steht, wenn er nicht einfach gebucht ist */
export async function StatusBadges({ booking: b, info: { pending, gone, declined } }: { booking: RowBooking; info: ReadBooking }) {
  const t = await getT();
  return (
    <>
      {(b.status !== "CONFIRMED" || b.noShowAt) && <span className={`badge ml-2 ${pending ? "bg-warn-wash text-warn" : "bg-bad-wash text-bad"}`}>{t(statusLabel(b))}</span>}
      {gone && <span className="badge ml-2 bg-warn-wash text-warn">{t("im Kalender gelöscht", "deleted in the calendar")}</span>}
      {declined && <span className="badge ml-2 bg-warn-wash text-warn">{t("vom Kunden im Kalender abgesagt", "cancelled by the customer in their calendar")}</span>}
    </>
  );
}

/** Alles, was über den Kunden und sein Anliegen bekannt ist. In einer Teilnehmerliste steht das Wichtigste schon in der Zeile. */
export async function CustomerFacts({ booking: b, info: { customer, guests, answers, over }, inList }: { booking: RowBooking; info: ReadBooking; inList?: boolean }) {
  const t = await getT();
  return (
    <>
      {customer?.company && !inList && <Detail label={t("Firma", "Company")}>{customer.company}</Detail>}
      {customer?.email && !inList && <Detail label={t("E-Mail", "Email")}><a className="link" href={`mailto:${customer.email}`}>{customer.email}</a></Detail>}
      {customer?.phone && !inList && <Detail label={t("Telefon", "Phone")}><a className="link" href={phoneLink(customer.phone)}>{customer.phone}</a></Detail>}
      {guests.length > 0 && <Detail label={t("Gäste", "Guests")}>{guests.map((g) => (g.name === g.email ? g.email : `${g.name} (${g.email})`)).join(", ")}</Detail>}
      {b.notes && <Detail label={t("Anliegen", "Subject")}><span className="whitespace-pre-line">{b.notes}</span></Detail>}
      {answers.map((a, i) => <Detail key={i} label={a.question}>{a.answer}</Detail>)}
      {b.language !== "DE" && <Detail label={t("Sprache", "Language")}>{t(LANGUAGES[b.language])}</Detail>}
      {b.enteredBy && <Detail label={t("Eingetragen von", "Added by")}>{b.enteredBy.name ?? b.enteredBy.email}</Detail>}
      {over && b.cancelReason && <Detail label={b.status === "DECLINED" ? t("Grund", "Reason") : t("Grund der Absage", "Reason for cancellation")}>{b.cancelReason}</Detail>}
    </>
  );
}

/** Beitreten und das Menü mit allem, was sich mit der Buchung tun lässt */
export async function BookingActions({ booking: b, info, editable, oneGroup, loneHost }: { booking: RowBooking; info: ReadBooking } & Pick<RowOptions, "editable" | "oneGroup" | "loneHost">) {
  const t = await getT();
  const { customer, upcoming, missable, changeable, pending, now, label } = info;
  if (!upcoming && !missable) return null;
  return (
    <div className="flex items-center gap-1">
      {upcoming && !oneGroup && <JoinVideo t={t} booking={b} now={now} />}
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
function gist(b: RowBooking, t: T, { over, answers }: ReadBooking) {
  const parts = [over && b.cancelReason && t(`Grund: ${b.cancelReason}`, `Reason: ${b.cancelReason}`), b.notes, ...answers.map((a) => `${a.question}${/[.:!?]$/.test(a.question) ? "" : ":"} ${a.answer}`)];
  return Array.from(parts.filter(Boolean).join(" · ").slice(0, 400)).slice(0, 240).join("");
}

/** Die Buchung eines Kunden, auch wenn sie zu einem Gruppentermin gehört */
async function SingleRow({ booking: b, timeZone, details, editable, oneCustomer, oneGroup, loneHost }: RowProps) {
  const t = await getT();
  const info = readBooking(b, t, { timeZone, editable });
  const { customer, name, guests, answers, pending, over, changeable, gone, declined, label, customerPath } = info;
  const told = !!(b.notes || answers.length || b.language !== "DE" || b.enteredBy || (over && b.cancelReason));
  const about = details && !oneGroup && gist(b, t, info);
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
              {customer?.company && <span className="py-0.5">{customer.company}</span>}
              {customer?.email && <a className="link py-0.5" href={`mailto:${customer.email}`}>{customer.email}</a>}
              {customer?.phone && <a className="link py-0.5" href={phoneLink(customer.phone)}>{customer.phone}</a>}
              {guests.length > 0 && <span className="py-0.5">{t("mit ", "with ")}{guests.map((g) => g.name).join(", ")}</span>}
            </p>
          ) : (
            <p className="text-sm text-muted">
              {[
                !oneCustomer && customer?.company,
                !oneCustomer && b.eventType.title,
                details && t(`bei ${b.host.name ?? b.host.email}`, `with ${b.host.name ?? b.host.email}`),
                b.groupId && t("Gruppe", "Group"),
                b.seriesId && t("Serie", "Series"),
                guests.length > 0 && t(`${guests.length} ${guests.length === 1 ? "Gast" : "Gäste"}`, `${guests.length} ${guests.length === 1 ? "guest" : "guests"}`),
              ].filter(Boolean).join(" · ")}
            </p>
          )}
          {about && <p className={`mt-1 text-sm text-soft [overflow-wrap:anywhere] ${pending ? "line-clamp-4" : "line-clamp-1"}`}>{about}</p>}
          {details && oneGroup && customer && told && (
            <details className="mt-1 text-sm">
              <summary className="w-fit font-medium text-soft">{t("Details", "Details")}</summary>
              <dl className="mt-2 space-y-2 border-l-2 border-line pl-3 [overflow-wrap:anywhere]">
                <CustomerFacts booking={b} info={info} inList />
              </dl>
            </details>
          )}
          {pending && changeable && <div className="mt-3"><RequestAnswer request={b} customer={name} timeZone={timeZone} t={t} /></div>}
          {gone && details && changeable && !oneGroup && (
            <div className="mt-3">
              {b.groupId ? <GoneEntry id={b.groupId} label={t(`${b.eventType.title} am ${formatDateTime(b.startTime, timeZone, t.locale)}`, `${b.eventType.title} on ${formatDateTime(b.startTime, timeZone, t.locale)}`)} who={t("Die Teilnehmer", "The participants")} scope="group" /> : <GoneEntry id={b.id} label={label} who={name} />}
            </div>
          )}
          {declined && details && changeable && <div className="mt-3"><DeclinedEntry id={b.id} label={label} who={name} /></div>}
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
export async function BookingDays({ bookings, timeZone, onlyHost, ...options }: { bookings: RowBooking[]; timeZone: string; onlyHost?: string } & Pick<RowOptions, "oneCustomer" | "loneHost">) {
  const t = await getT();
  return daysOf(bookings, (b) => b.startTime, timeZone, t).map(({ day, label, items }) => (
    <section key={day}>
      <h2 className="mb-2 text-sm font-semibold text-soft">{label}</h2>
      <div className="card divide-y divide-line p-0">
        {items.map((b) => (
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
