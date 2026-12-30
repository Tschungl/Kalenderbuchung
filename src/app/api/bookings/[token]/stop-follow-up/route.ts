import { customerRoute } from "@/lib/customerRoute";
import { db } from "@/lib/db";
import { CustomerError } from "@/lib/texts/errors";

/** POST /api/bookings/:token/stop-follow-up  ->  Zustimmung zur Nachricht nach dem Termin zurücknehmen */
export const POST = customerRoute("manage", async (_req, { params }: { params: Promise<{ token: string }> }) => {
  const booking = await db.booking.findUnique({ where: { manageToken: (await params).token }, select: { id: true } });
  if (!booking) throw new CustomerError((tx) => tx.bookingNotFound, 404);
  await db.booking.update({ where: { id: booking.id }, data: { followUpAllowed: false } });
  return { ok: true };
});
