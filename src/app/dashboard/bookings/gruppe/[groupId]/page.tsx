import { notFound } from "next/navigation";
import { History } from "@/components/dashboard/ActivityList";
import { BookingMenu } from "@/components/dashboard/BookingMenu";
import { BookingRow, groupLinks } from "@/components/dashboard/BookingRow";
import { Changed, Done } from "@/components/dashboard/Changed";
import { GoneEntry } from "@/components/dashboard/GoneEntry";
import { CopyButton } from "@/components/ui/CopyButton";
import { Icon } from "@/components/ui/Icon";
import { WarmLink } from "@/components/ui/WarmLink";
import { readActivity } from "@/lib/activity";
import { MAX_ROWS, ROW_DETAILS } from "@/lib/bookingFilter";
import { formatDay } from "@/lib/calendarGrid";
import { nowMs } from "@/lib/clock";
import { db } from "@/lib/db";
import { joinPath } from "@/lib/entry";
import { OLDEST_FIRST } from "@/lib/group";
import { formatDateTime, mailEnabled } from "@/lib/mail";
import { mailToAll } from "@/lib/mailto";
import { seatsLeft, seatsOf, seatsText } from "@/lib/seats";
import { storable } from "@/lib/security/input";
import { accessOf, mayEdit, requireMember } from "@/lib/session";
import { getT, pageTitle } from "@/lib/teamLanguage";
import { lacksLink } from "@/lib/videoLink";
import { dayInZone, formatTime } from "@/lib/zone";

export const generateMetadata = pageTitle("Gruppentermin", "Group appointment");

type Props = {
  params: Promise<{ groupId: string }>;
  /** Kennung der Buchung, die gerade dazukam, oder des ganzen Gruppentermins */
  searchParams: Promise<{ eingetragen?: string; verschoben?: string }>;
};

const load = (organizationId: string, groupId: string) =>
  db.booking.findMany({
    where: { organizationId, groupId },
    include: {
      ...ROW_DETAILS,
      eventType: { select: { ...ROW_DETAILS.eventType.select, archivedAt: true, hosts: { orderBy: { id: "asc" }, select: { userId: true } } } },
    },
    orderBy: OLDEST_FIRST,
  });

/** Ein Gruppentermin mit allen, die kommen */
export default async function GroupPage({ params, searchParams }: Props) {
  const t = await getT();
  const ctx = await requireMember();
  const { org, user, membership, loneHost } = ctx;
  const { onlyHost } = accessOf(ctx);
  const groupId = storable((await params).groupId);
  const bookings = await load(org.id, groupId);
  const coming = bookings.filter((b) => b.status === "CONFIRMED");
  // Zeit und Gastgeber stimmen nur bei denen, die noch kommen. Wer abgesagt hat, blieb beim Verschieben zurück.
  const session = coming[0] ?? bookings.at(-1);
  if (!session || (onlyHost && !mayEdit(session, onlyHost, "MEMBER"))) notFound();

  const { eventType, startTime, endTime } = session;
  const { eingetragen, verschoben } = await searchParams;
  const changed = coming.find((b) => b.id === (eingetragen ?? verschoben));
  const [history, coHosts] = await Promise.all([
    readActivity({ bookingId: groupId }, MAX_ROWS, user.timeZone, t),
    session.coHostIds.length ? db.user.findMany({ where: { id: { in: session.coHostIds } }, select: { name: true, email: true }, orderBy: { id: "asc" } }) : [],
  ]);
  const hosts = [session.host, ...coHosts].map((h) => h.name ?? h.email).join(", ");
  const rest = bookings.filter((b) => b.status !== "CONFIRMED");
  const taken = coming.reduce((sum, b) => sum + seatsOf(b), 0);
  const now = nowMs();
  const upcoming = coming.length > 0 && startTime.getTime() > now;
  const editable = mayEdit(session, user.id, membership.role);
  const joinUrl = upcoming && seatsLeft(eventType.seats, taken) > 0 && !eventType.archivedAt ? joinPath(eventType, session, user.id, membership.role) : null;
  const addresses = [...new Set(coming.flatMap((b) => b.attendees.flatMap((a) => a.email ?? [])))];
  const label = t(`${eventType.title} am ${formatDateTime(startTime, user.timeZone, t.locale)}`, `${eventType.title} on ${formatDateTime(startTime, user.timeZone, t.locale)}`);
  const mailto = mailToAll(addresses, label);
  const day = dayInZone(startTime.getTime(), user.timeZone);
  const row = (b: (typeof bookings)[number]) => <BookingRow key={b.id} booking={b} timeZone={user.timeZone} details oneGroup editable={editable} />;
  return (
    <div className="space-y-6">
      <div>
        <WarmLink href="/dashboard/bookings" className="link inline-flex items-center gap-1 text-sm">
          <Icon name="left" className="h-4 w-4" />
          {t("Alle Buchungen", "All bookings")}
        </WarmLink>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
          <div className="min-w-0">
            <h1 className={`page-title [overflow-wrap:anywhere] ${coming.length ? "" : "text-muted"}`}>
              {eventType.title}
              {!coming.length && <span className="badge ml-3 bg-bad-wash align-middle text-bad">{t("abgesagt", "cancelled")}</span>}
            </h1>
            <p className="mt-1 text-soft [overflow-wrap:anywhere]">
              {formatDay(day, t.locale)} {day.slice(0, 4)}, {formatTime(startTime.getTime(), user.timeZone)}{t(" bis ", " to ")}{formatTime(endTime.getTime(), user.timeZone)}{t(" Uhr bei ", " with ")}{hosts}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {joinUrl && (
              <WarmLink href={joinUrl} className="btn">
                <Icon name="plus" className="h-4 w-4" />
                {t("Teilnehmer eintragen", "Add participant")}
              </WarmLink>
            )}
            {upcoming && <BookingMenu id={groupId} label={label} scope="group" {...groupLinks(session, { changeable: editable, loneHost })} />}
          </div>
        </div>
      </div>
      {verschoben === groupId && upcoming && <Done>{t("Der Termin ist für alle verschoben. ", "The appointment has been rescheduled for everyone. ")}{mailEnabled() && addresses.length > 0 && t("Die neue Zeit geht per E-Mail an die Teilnehmer.", "The participants will receive the new time by email.")}</Done>}
      {changed && <Done><Changed booking={changed} moved={!!verschoben} timeZone={user.timeZone} /></Done>}

      {coming.length > 0 ? (
        <>
          <div className="card space-y-4">
            <div>
              <p className="font-semibold">{seatsText(eventType.seats, taken, t)}{endTime.getTime() > now ? t(" Plätzen belegt", " places taken") : t(" Plätzen waren belegt", " places were taken")}</p>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-line" aria-hidden="true">
                <div className="h-full rounded-full bg-accent" style={{ width: `${Math.min(100, (taken / eventType.seats) * 100)}%` }} />
              </div>
            </div>
            {lacksLink(session) && endTime.getTime() > now && <p className="text-sm">{t("Es gibt noch keinen Link zur Videokonferenz. Bitte schick ihn selbst.", "There is no link to the video call yet. Please send it yourself.")}</p>}
            {session.calendarGoneAt && editable && upcoming && <GoneEntry id={groupId} label={label} who={t("Die Teilnehmer", "The participants")} scope="group" />}
            {(addresses.length > 0 || session.meetingUrl) && (
              <div>
                <div className="flex flex-wrap gap-2">
                  {session.meetingUrl && endTime.getTime() > now && (
                    <a href={session.meetingUrl} target="_blank" rel="noreferrer" className="btn-secondary btn-sm">
                      <Icon name="video" className="h-4 w-4" />
                      {t("Videokonferenz öffnen", "Open video call")}
                    </a>
                  )}
                  {mailto && (
                    <a href={mailto} className="btn-secondary btn-sm">
                      <Icon name="mail" className="h-4 w-4" />
                      {t("Allen schreiben", "Write to everyone")}
                    </a>
                  )}
                  {addresses.length > 1 && <CopyButton value={addresses.join(", ")} label={t("E-Mail-Adressen kopieren", "Copy email addresses")} />}
                </div>
                {addresses.length > 1 && <p className="hint">{t("Füge die Adressen als Blindkopie (BCC) ein. Sonst sehen die Teilnehmer, wer noch kommt.", "Enter the addresses as blind copy (BCC). Otherwise, the participants can see who else is coming.")}</p>}
              </div>
            )}
          </div>
          <section>
            <h2 className="mb-2 text-sm font-semibold text-soft">{t("Teilnehmer", "Participants")}</h2>
            <div className="card divide-y divide-line p-0">{coming.map(row)}</div>
          </section>
        </>
      ) : (
        <p className="card text-soft">{t("Zu diesem Termin kommt niemand mehr. Er steht nicht mehr im Kalender, und die Zeit ist wieder frei.", "No one is coming to this appointment any more. It has been removed from the calendar, and the time is free again.")}</p>
      )}
      {rest.length > 0 && (
        <details>
          <summary className="w-fit text-sm font-semibold text-soft">{rest.length === 1 ? t("Eine Absage", "One cancellation") : t(`${rest.length} Absagen`, `${rest.length} cancellations`)}</summary>
          <div className="card mt-2 divide-y divide-line p-0">{rest.map(row)}</div>
        </details>
      )}
      <History entries={history} timeZone={user.timeZone} />
    </div>
  );
}
