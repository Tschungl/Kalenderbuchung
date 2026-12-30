import { at, noteBooking } from "@/lib/activity";
import type { BookingDetails } from "@/lib/bookingEffects";
import type { Actor } from "@/lib/bookingMails";
import { db } from "@/lib/db";
import { UserError } from "@/lib/formAction";
import { bookingPayload } from "@/lib/integrations/webhooks";
import { enqueue, runSoon, webhookJobs } from "@/lib/jobs";
import { both } from "@/lib/texts/team";

/**
 * Vermerkt, dass der Kunde nicht gekommen ist, oder nimmt das zurück. Er zählt dann in der Statistik als nicht
 * erschienen und bekommt keine Nachricht nach dem Termin. Ohne `by` kam der Aufruf über die REST-API.
 */
export async function setNoShow(booking: BookingDetails, missed: boolean, { by = {}, now = new Date() }: { by?: Partial<Actor>; now?: Date } = {}) {
  if (booking.status !== "CONFIRMED" || booking.startTime > now) throw new UserError("Das geht nur bei Terminen, die schon begonnen haben.", "This is only possible for appointments that have already started.");
  const noShowAt = missed ? now : null;
  const jobs = await db.$transaction(async (tx) => {
    // Wer zweimal klickt oder zu zweit arbeitet, soll keine doppelten Webhooks auslösen
    const { count } = await tx.booking.updateMany({ where: { id: booking.id, status: "CONFIRMED", noShowAt: missed ? null : { not: null } }, data: { noShowAt } });
    if (!count) return null;
    const data = { ...bookingPayload({ ...booking, noShowAt }), eventTypeSlug: booking.eventType.slug };
    return enqueue(tx, booking.organizationId, await webhookJobs(tx, booking.organizationId, [{ event: "booking.no_show", data }]));
  });
  if (!jobs) return;
  await runSoon(jobs);
  await noteBooking(booking, by, both(`hat beim Termin am ${at(booking.startTime)} „nicht erschienen“ ${missed ? "vermerkt" : "zurückgenommen"}`, `${missed ? "marked" : "removed"} “no-show” for the appointment on ${at(booking.startTime)}`));
}
