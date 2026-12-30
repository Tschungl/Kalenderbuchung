import { notFound } from "next/navigation";
import { WhenField } from "@/components/entry/WhenField";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { Icon } from "@/components/ui/Icon";
import { WarmLink } from "@/components/ui/WarmLink";
import { durationsOf } from "@/lib/bookable";
import { movedBooking } from "@/lib/booking";
import { BOOKING_DETAILS } from "@/lib/bookingEffects";
import { nowMs } from "@/lib/clock";
import { db } from "@/lib/db";
import { ANYONE } from "@/lib/entry";
import { formatDateTime } from "@/lib/mail";
import { storable } from "@/lib/security/input";
import { mayEdit, requireMember } from "@/lib/session";
import { initialStartTimes, loadEventTypeOf, withoutCustomerRules } from "@/lib/slots";
import { moveBookingFromDashboard } from "../../../actions";

export const metadata = { title: "Termin verschieben" };

export default async function MovePage({ params }: { params: Promise<{ id: string }> }) {
  const { org, user, membership } = await requireMember();
  const booking = await db.booking.findFirst({ where: { id: storable((await params).id), organizationId: org.id }, include: BOOKING_DETAILS });
  if (!booking || !mayEdit(booking, user.id, membership.role)) notFound();
  const now = nowMs();
  const open = booking.status === "CONFIRMED" && booking.startTime.getTime() > now;
  const et = open ? await loadEventTypeOf(booking, { forTeam: true }) : null;
  const customer = booking.attendees.find((a) => !a.isGuest) ?? booking.attendees[0];
  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <WarmLink href="/dashboard/bookings" className="link inline-flex items-center gap-1 text-sm">
          <Icon name="left" className="h-4 w-4" />
          Alle Buchungen
        </WarmLink>
        <h1 className="page-title mt-3">Termin verschieben</h1>
        <p className="mt-1 text-soft [overflow-wrap:anywhere]">
          {booking.eventType.title}{customer && ` mit ${customer.name}`}, bisher am {formatDateTime(booking.startTime, user.timeZone)}
        </p>
      </div>
      <div className="card">
        {et ? (
          <ActionForm action={moveBookingFromDashboard} className="space-y-6">
            <input type="hidden" name="id" value={booking.id} />
            <h2 className="section-title">Neue Zeit</h2>
            <WhenField
              query={{ org: org.slug, event: booking.eventType.slug, move: booking.manageToken, team: ANYONE }}
              durations={durationsOf(et)}
              durationMin={et.durationMin}
              initial={initialStartTimes(withoutCustomerRules(et), movedBooking(booking))}
              rendered={{ now, timeZone: user.timeZone }}
            />
            <p className="text-sm text-soft">
              {customer?.email
                ? `${customer.name} bekommt eine E-Mail mit der neuen Zeit und eine neue Einladung für den Kalender.`
                : `Von ${customer?.name ?? "diesem Kunden"} ist keine E-Mail-Adresse gespeichert. Sag selbst Bescheid.`}
            </p>
            <SubmitButton busy="Wird verschoben…">Termin verschieben</SubmitButton>
          </ActionForm>
        ) : (
          <p>{booking.status === "PENDING" ? "Diese Anfrage ist noch nicht bestätigt. Beantworte sie zuerst." : "Dieser Termin lässt sich nicht mehr verschieben."}</p>
        )}
      </div>
    </div>
  );
}
