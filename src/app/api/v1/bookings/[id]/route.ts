import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { cancelBooking } from "@/lib/booking";
import { noSuchBooking, withApiKey } from "@/lib/integrations/api";
import { bookingPayload } from "@/lib/integrations/webhooks";

type Ctx = { params: Promise<{ id: string }> };

async function find(orgId: string, id: string) {
  return db.booking.findFirst({ where: { id, organizationId: orgId }, include: { attendees: true } });
}

/** GET /api/v1/bookings/:id */
export const GET = withApiKey<Ctx>(async (_req, org, { params }, t) => {
  const booking = await find(org.id, (await params).id);
  if (!booking) return noSuchBooking(t);
  return NextResponse.json({ data: bookingPayload(booking) });
});

/** DELETE /api/v1/bookings/:id?reason=...  ->  absagen (Kalender-Event wird mitgelöscht, der Grund steht in der Mail) */
export const DELETE = withApiKey<Ctx>(async (req, org, { params }, t) => {
  const booking = await find(org.id, (await params).id);
  if (!booking) return noSuchBooking(t);
  const reason = new URL(req.url).searchParams.get("reason")?.slice(0, 500);
  await cancelBooking(booking.manageToken, { by: { name: org.name }, reason });
  const updated = await find(org.id, booking.id);
  return NextResponse.json({ data: bookingPayload(updated!) });
});
