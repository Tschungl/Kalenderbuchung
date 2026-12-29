import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { rescheduleBooking } from "@/lib/booking";
import { withApiKey } from "@/lib/integrations/api";
import { bookingPayload } from "@/lib/integrations/webhooks";
import { readJson } from "@/lib/security/http";
import { instantSchema } from "@/lib/validation";

type Ctx = { params: Promise<{ id: string }> };
const Body = z.object({ start: instantSchema });

/** POST /api/v1/bookings/:id/reschedule  { start }  ->  neue Buchung (die alte wird abgesagt). Eine offene Anfrage bekommt nur die neue Zeit. */
export const POST = withApiKey<Ctx>(async (req, org, { params }) => {
  const parsed = Body.safeParse(await readJson(req));
  if (!parsed.success) return NextResponse.json({ error: "Ungültige Zeit" }, { status: 400 });
  const old = await db.booking.findFirst({ where: { id: (await params).id, organizationId: org.id } });
  if (!old) return NextResponse.json({ error: "Buchung nicht gefunden" }, { status: 404 });
  const created = await rescheduleBooking(old.manageToken, parsed.data.start, { byTeam: true });
  const full = await db.booking.findUniqueOrThrow({ where: { id: created.id }, include: { attendees: true } });
  return NextResponse.json({ data: bookingPayload(full) }, { status: 201 });
});
