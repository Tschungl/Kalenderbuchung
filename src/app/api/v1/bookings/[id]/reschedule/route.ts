import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { rescheduleBooking } from "@/lib/booking";
import { noSuchBooking, withApiKey } from "@/lib/integrations/api";
import { RescheduleBody } from "@/lib/integrations/apiShapes";
import { bookingPayload } from "@/lib/integrations/webhooks";
import { readJson } from "@/lib/security/http";

type Ctx = { params: Promise<{ id: string }> };

/** POST /api/v1/bookings/:id/reschedule  { start }  ->  neue Buchung (die alte wird abgesagt). Eine offene Anfrage bekommt nur die neue Zeit. */
export const POST = withApiKey<Ctx>(async (req, org, { params }, t) => {
  const parsed = RescheduleBody.safeParse(await readJson(req));
  if (!parsed.success) return NextResponse.json({ error: t("Ungültige Zeit", "Invalid time") }, { status: 400 });
  const old = await db.booking.findFirst({ where: { id: (await params).id, organizationId: org.id } });
  if (!old) return noSuchBooking(t);
  const created = await rescheduleBooking(old.manageToken, parsed.data.start, { byTeam: true });
  const full = await db.booking.findUniqueOrThrow({ where: { id: created.id }, include: { attendees: true } });
  return NextResponse.json({ data: bookingPayload(full) }, { status: 201 });
});
