import { notFound, redirect } from "next/navigation";
import { History } from "@/components/dashboard/ActivityList";
import { BookingActions, CustomerFacts, Detail, StatusBadges, readBooking } from "@/components/dashboard/BookingRow";
import { DeclinedEntry } from "@/components/dashboard/DeclinedEntry";
import { GoneEntry } from "@/components/dashboard/GoneEntry";
import { SeriesCard } from "@/components/dashboard/SeriesCard";
import { RequestAnswer } from "@/components/RequestAnswer";
import { Icon } from "@/components/ui/Icon";
import { WarmLink } from "@/components/ui/WarmLink";
import { historyOf } from "@/lib/activity";
import { ROW_DETAILS, visibleBookings } from "@/lib/bookingFilter";
import { bookingPath } from "@/lib/bookingStatus";
import { formatDay } from "@/lib/calendarGrid";
import { db } from "@/lib/db";
import { groupPath } from "@/lib/group";
import { formatDateTime } from "@/lib/mail";
import { storable } from "@/lib/security/input";
import { seriesOf } from "@/lib/series";
import { accessOf, mayEdit, requireMember } from "@/lib/session";
import { getT, pageTitle } from "@/lib/teamLanguage";
import { lacksLink } from "@/lib/videoLink";
import { dayInZone, formatTime } from "@/lib/zone";

export const generateMetadata = pageTitle("Termin", "Appointment");

/** Ein Termin mit allem, was dazu bekannt ist. Hierher führen die Wochenansicht und die Mails an Gastgeber. */
export default async function BookingPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  const ctx = await requireMember();
  const { user, membership, loneHost } = ctx;
  const { timeZone } = user;
  const id = storable((await params).id);
  const booking = await db.booking.findFirst({ where: { AND: [visibleBookings(accessOf(ctx)), { OR: [{ id }, { groupId: id }] }] }, include: ROW_DETAILS });
  if (!booking) notFound();
  if (booking.groupId) redirect(groupPath(booking.groupId));

  const { startTime, endTime, eventType, coHostIds, rescheduledFromId, seriesId } = booking;
  const neighbour = { select: { id: true, startTime: true, status: true } } as const;
  const [history, series, coHosts, before, after] = await Promise.all([
    historyOf(id, timeZone, t),
    seriesId ? seriesOf(accessOf(ctx), seriesId) : [],
    coHostIds.length ? db.user.findMany({ where: { id: { in: coHostIds } }, select: { name: true, email: true }, orderBy: { id: "asc" } }) : [],
    rescheduledFromId ? db.booking.findUnique({ where: { id: rescheduledFromId }, ...neighbour }) : null,
    db.booking.findFirst({ where: { rescheduledFromId: id, status: { not: "DECLINED" } }, orderBy: { createdAt: "desc" }, ...neighbour }),
  ]);
  const editable = mayEdit(booking, user.id, membership.role);
  const info = readBooking(booking, t, { timeZone, editable });
  const { customer, name, pending, over, upcoming, changeable, gone, declined, label, customerPath } = info;
  const day = dayInZone(startTime.getTime(), timeZone);
  const hosts = [booking.host, ...coHosts].map((h) => h.name ?? h.email).join(", ");
  const other = (b: { id: string; startTime: Date }) => <WarmLink href={bookingPath(b.id)} className="link">{formatDateTime(b.startTime, timeZone, t.locale)}</WarmLink>;
  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <WarmLink href="/dashboard/bookings" className="link inline-flex items-center gap-1 text-sm">
          <Icon name="left" className="h-4 w-4" />
          {t("Alle Buchungen", "All bookings")}
        </WarmLink>
        <div className="mt-3 flex items-start justify-between gap-x-6">
          <div className="min-w-0">
            <h1 className={`page-title [overflow-wrap:anywhere] ${over ? "text-muted" : ""}`}>
              {name}
              <span className="align-middle"><StatusBadges booking={booking} info={info} /></span>
            </h1>
            <p className="mt-1 text-soft [overflow-wrap:anywhere]">{eventType.title}{t(" bei ", " with ")}{hosts}{booking.hostWished && t(", vom Kunden ausgesucht", ", chosen by the customer")}</p>
          </div>
          <BookingActions booking={booking} info={info} editable={editable} loneHost={loneHost} />
        </div>
      </div>
      <div className="card space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <p>
            <span className="block text-sm font-medium text-soft">{formatDay(day, t.locale)} {day.slice(0, 4)}</span>
            <span className={`text-2xl font-bold tabular-nums tracking-tight ${over ? "text-muted line-through" : ""}`}>{formatTime(startTime.getTime(), timeZone)}</span>
            <span className="font-semibold">{t(" bis ", " to ")}{formatTime(endTime.getTime(), timeZone)}{t(" Uhr", "")}</span>
          </p>
          <div className="flex flex-wrap gap-2">
            {upcoming && booking.meetingUrl && (
              <a href={booking.meetingUrl} target="_blank" rel="noreferrer" className="btn-secondary btn-sm">
                <Icon name="video" className="h-4 w-4" />
                {t("Videokonferenz öffnen", "Open video call")}
              </a>
            )}
            {changeable && !pending && (
              <WarmLink href={`${bookingPath(booking.id)}/verschieben`} className="btn-secondary btn-sm">
                <Icon name="repeat" className="h-4 w-4" />
                {t("Verschieben", "Reschedule")}
              </WarmLink>
            )}
            {over && editable && customer && !after && (
              <WarmLink href={`/dashboard/bookings/neu?${new URLSearchParams({ typ: eventType.slug, kunde: customer.id })}`} className="btn-secondary btn-sm">
                <Icon name="plus" className="h-4 w-4" />
                {t("Neuen Termin eintragen", "Add new appointment")}
              </WarmLink>
            )}
            <WarmLink href={`/dashboard/bookings?${new URLSearchParams({ zeit: "woche", ab: day, host: booking.hostId })}`} className="btn-secondary btn-sm">
              <Icon name="calendar" className="h-4 w-4" />
              {t("In der Woche zeigen", "Show in week view")}
            </WarmLink>
          </div>
        </div>
        {pending && changeable && <RequestAnswer request={booking} customer={name} timeZone={timeZone} t={t} />}
        {gone && changeable && <GoneEntry id={booking.id} label={label} who={name} />}
        {declined && changeable && <DeclinedEntry id={booking.id} label={label} who={name} />}
        <dl className="grid gap-x-8 gap-y-4 border-t border-line pt-5 [overflow-wrap:anywhere] sm:grid-cols-2">
          {after && <Detail label={after.status === "PENDING" ? t("Andere Zeit angefragt", "Different time requested") : t("Verschoben auf", "Moved to")}>{other(after)}</Detail>}
          {before && <Detail label={pending ? t("Gilt bis zur Zusage", "Valid until accepted") : t("Verschoben, vorher", "Moved, previously")}>{other(before)}</Detail>}
          {upcoming && !pending && lacksLink(booking) && <Detail label={t("Videokonferenz", "Video call")}>{t("Es gibt noch keinen Link. Bitte schick ihn selbst.", "There is no link yet. Please send it yourself.")}</Detail>}
          <CustomerFacts booking={booking} info={info} />
          <Detail label={t("Gebucht am", "Booked on")}>{formatDateTime(booking.createdAt, timeZone, t.locale)}</Detail>
        </dl>
        {customer && <p className="text-sm"><WarmLink href={customerPath!} className="link">{t("Alle Termine mit ", "All appointments with ")}{customer.name}</WarmLink></p>}
      </div>
      {series.length > 1 && <SeriesCard bookings={series} current={id} title={t(`Serie mit ${series.length} Terminen`, `Series of ${series.length} appointments`)} label={t(`${eventType.title} mit ${name}`, `${eventType.title} with ${name}`)} timeZone={timeZone} editable={editable} />}
      <History entries={history} timeZone={timeZone} />
    </div>
  );
}
