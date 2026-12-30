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
import { moveBookingFromDashboard } from "../../../actions";

export const metadata = { title: "Termin verschieben" };

/** Verschiebt eine Buchung oder, mit der Kennung einer Gruppe, einen Gruppentermin für alle */
export default async function MovePage({ params }: { params: Promise<{ id: string }> }) {
  const { org, user, membership } = await requireMember();
  const { booking, whole } = (await findAppointment(org.id, storable((await params).id))) ?? notFound();
  if (!mayEdit(booking, user.id, membership.role)) notFound();
  const { groupId, eventType } = booking;
  const now = nowMs();
  const open = booking.status === "CONFIRMED" && booking.startTime.getTime() > now;
  const et = open ? await (whole ? typeForGroup(booking) : loadEventTypeOf(booking, { forTeam: true })) : null;
  const concerned = whole ? await bookingsSharing(booking) : [booking];
  const customers = concerned.flatMap((b) => b.attendees.find((a) => !a.isGuest) ?? b.attendees[0] ?? []);
  const title = whole ? "Gruppentermin verschieben" : groupId ? "Teilnehmer umbuchen" : "Termin verschieben";
  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <WarmLink href={groupId ? groupPath(groupId) : "/dashboard/bookings"} className="link inline-flex items-center gap-1 text-sm">
          <Icon name="left" className="h-4 w-4" />
          {groupId ? "Alle Teilnehmer" : "Alle Buchungen"}
        </WarmLink>
        <h1 className="page-title mt-3">{title}</h1>
        <p className="mt-1 text-soft [overflow-wrap:anywhere]">
          {eventType.title}{!whole && customers[0] && ` mit ${customers[0].name}`}, bisher am {formatDateTime(booking.startTime, user.timeZone)}
        </p>
      </div>
      <div className="card">
        {et ? (
          <ActionForm action={moveBookingFromDashboard} className="space-y-6">
            <input type="hidden" name="id" value={whole ? groupId! : booking.id} />
            <h2 className="section-title">Neue Zeit</h2>
            <WhenField
              query={{ org: org.slug, event: eventType.slug, ...(whole ? { group: groupId! } : { move: booking.manageToken, team: ANYONE }) }}
              durations={durationsOf(et)}
              durationMin={et.durationMin}
              initial={initialStartTimes(withoutCustomerRules(et), whole ? movedGroup(booking) : await movedBooking(booking))}
              rendered={{ now, timeZone: user.timeZone }}
            />
            <Notified customers={customers} whole={whole} />
            <SubmitButton busy="Wird verschoben…">{whole ? "Für alle verschieben" : title}</SubmitButton>
          </ActionForm>
        ) : (
          <p>{booking.status === "PENDING" ? "Diese Anfrage ist noch nicht bestätigt. Beantworte sie zuerst." : "Dieser Termin lässt sich nicht mehr verschieben."}</p>
        )}
      </div>
    </div>
  );
}

/** Wer die neue Zeit per E-Mail erfährt und wem man selbst Bescheid sagen muss */
function Notified({ customers, whole }: { customers: { name: string; email: string | null }[]; whole: boolean }) {
  const unreachable = customers.filter((c) => !c.email).map((c) => c.name);
  const missing = unreachable.length > 0 && `Von ${list(unreachable)} ist keine E-Mail-Adresse gespeichert. Sag selbst Bescheid.`;
  const told = whole ? "Alle Teilnehmer bekommen" : `${customers[0]?.name ?? "Der Kunde"} bekommt`;
  return (
    <p className="text-sm text-soft [overflow-wrap:anywhere]">
      {unreachable.length < customers.length && `${told} eine E-Mail mit der neuen Zeit und dem Termin für den Kalender. `}
      {missing || (!customers.length && "Zu diesem Termin sind keine Kundendaten mehr gespeichert.")}
    </p>
  );
}

/** „Kim, Alex und 3 weiteren“ */
function list(names: string[]) {
  const [shown, rest] = [names.slice(0, 3), names.length - 3];
  if (rest > 0) return `${shown.join(", ")} und ${rest} weiteren`;
  return [shown.slice(0, -1).join(", "), shown.at(-1)].filter(Boolean).join(" und ");
}
