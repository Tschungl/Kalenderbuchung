import { notFound } from "next/navigation";
import { WhenField } from "@/components/entry/WhenField";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { Icon } from "@/components/ui/Icon";
import { WarmLink } from "@/components/ui/WarmLink";
import { durationsOf } from "@/lib/bookable";
import { movedBooking } from "@/lib/booking";
import { bookingsSharing, findAppointment } from "@/lib/bookingEffects";
import { nowMs } from "@/lib/clock";
import { ANYONE } from "@/lib/entry";
import { groupPath } from "@/lib/group";
import { movedGroup, typeForGroup } from "@/lib/groupActions";
import { formatDateTime } from "@/lib/mail";
import { storable } from "@/lib/security/input";
import { mayEdit, requireMember } from "@/lib/session";
import { initialStartTimes, loadEventTypeOf, withoutCustomerRules } from "@/lib/slots";
import { getT, pageTitle } from "@/lib/teamLanguage";
import type { T } from "@/lib/texts/team";
import { moveBookingFromDashboard } from "../../../actions";

export const generateMetadata = pageTitle("Termin verschieben", "Reschedule appointment");

/** Verschiebt eine Buchung oder, mit der Kennung einer Gruppe, einen Gruppentermin für alle */
export default async function MovePage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  const { org, user, membership } = await requireMember();
  const { booking, whole } = (await findAppointment(org.id, storable((await params).id))) ?? notFound();
  if (!mayEdit(booking, user.id, membership.role)) notFound();
  const { groupId, eventType } = booking;
  const now = nowMs();
  const open = booking.status === "CONFIRMED" && booking.startTime.getTime() > now;
  const et = open ? await (whole ? typeForGroup(booking) : loadEventTypeOf(booking, { forTeam: true })) : null;
  const concerned = whole ? await bookingsSharing(booking) : [booking];
  const customers = concerned.flatMap((b) => b.attendees.find((a) => !a.isGuest) ?? b.attendees[0] ?? []);
  const title = whole ? t("Gruppentermin verschieben", "Reschedule group appointment") : groupId ? t("Teilnehmer umbuchen", "Move participant") : t("Termin verschieben", "Reschedule appointment");
  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <WarmLink href={groupId ? groupPath(groupId) : "/dashboard/bookings"} className="link inline-flex items-center gap-1 text-sm">
          <Icon name="left" className="h-4 w-4" />
          {groupId ? t("Alle Teilnehmer", "All participants") : t("Alle Buchungen", "All bookings")}
        </WarmLink>
        <h1 className="page-title mt-3">{title}</h1>
        <p className="mt-1 text-soft [overflow-wrap:anywhere]">
          {eventType.title}{!whole && customers[0] && t(` mit ${customers[0].name}`, ` with ${customers[0].name}`)}{t(", bisher am ", ", currently on ")}{formatDateTime(booking.startTime, user.timeZone, t.locale)}
        </p>
      </div>
      <div className="card">
        {et ? (
          <ActionForm action={moveBookingFromDashboard} className="space-y-6">
            <input type="hidden" name="id" value={whole ? groupId! : booking.id} />
            <h2 className="section-title">{t("Neue Zeit", "New time")}</h2>
            <WhenField
              query={{ org: org.slug, event: eventType.slug, ...(whole ? { group: groupId! } : { move: booking.manageToken, team: ANYONE }) }}
              durations={durationsOf(et)}
              durationMin={et.durationMin}
              initial={initialStartTimes(withoutCustomerRules(et), whole ? movedGroup(booking) : await movedBooking(booking))}
              rendered={{ now, timeZone: user.timeZone }}
            />
            <Notified customers={customers} whole={whole} />
            <SubmitButton busy={t("Wird verschoben…", "Rescheduling…")}>{whole ? t("Für alle verschieben", "Reschedule for everyone") : title}</SubmitButton>
          </ActionForm>
        ) : (
          <p>{booking.status === "PENDING" ? t("Diese Anfrage ist noch nicht bestätigt. Beantworte sie zuerst.", "This request has not been confirmed yet. Answer it first.") : t("Dieser Termin lässt sich nicht mehr verschieben.", "This appointment can no longer be rescheduled.")}</p>
        )}
      </div>
    </div>
  );
}

/** Wer die neue Zeit per E-Mail erfährt und wem man selbst Bescheid sagen muss */
async function Notified({ customers, whole }: { customers: { name: string; email: string | null }[]; whole: boolean }) {
  const t = await getT();
  const unreachable = customers.filter((c) => !c.email).map((c) => c.name);
  const missing = unreachable.length > 0 && t(`Von ${list(unreachable, t)} ist keine E-Mail-Adresse gespeichert. Sag selbst Bescheid.`, `There is no email address for ${list(unreachable, t)}. Please let them know yourself.`);
  const who = customers[0]?.name ?? t("Der Kunde", "The customer");
  const told = whole ? t("Alle Teilnehmer bekommen", "All participants will receive") : t(`${who} bekommt`, `${who} will receive`);
  return (
    <p className="text-sm text-soft [overflow-wrap:anywhere]">
      {unreachable.length < customers.length && t(`${told} eine E-Mail mit der neuen Zeit und dem Termin für den Kalender. `, `${told} an email with the new time and the appointment for their calendar. `)}
      {missing || (!customers.length && t("Zu diesem Termin sind keine Kundendaten mehr gespeichert.", "No customer data is stored for this appointment any more."))}
    </p>
  );
}

/** „Kim, Alex und 3 weiteren“ */
function list(names: string[], t: T) {
  const [shown, rest] = [names.slice(0, 3), names.length - 3];
  if (rest > 0) return t(`${shown.join(", ")} und ${rest} weiteren`, `${shown.join(", ")} and ${rest} more`);
  return [shown.slice(0, -1).join(", "), shown.at(-1)].filter(Boolean).join(t(" und ", " and "));
}
