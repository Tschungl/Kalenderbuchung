import { NextResponse } from "next/server";
import { BOOKING_DETAILS } from "@/lib/bookingEffects";
import { db } from "@/lib/db";
import { UserError } from "@/lib/formAction";
import { candidatesFor, obstacleFor } from "@/lib/handover";
import { noSuchBooking, withApiKey } from "@/lib/integrations/api";

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/v1/bookings/:id/candidates  ->  wer den Termin übernehmen könnte */
export const GET = withApiKey<Ctx>(async (_req, org, { params }, t) => {
  const booking = await db.booking.findFirst({ where: { id: (await params).id, organizationId: org.id }, include: BOOKING_DETAILS });
  if (!booking) return noSuchBooking(t);
  const obstacle = await obstacleFor(booking);
  if (obstacle) throw new UserError(obstacle);
  return NextResponse.json({ data: (await candidatesFor(booking)).map((c) => ({ ...c, note: t(c.note) })) });
});
