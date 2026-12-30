import { NextResponse } from "next/server";
import { BOOKING_DETAILS } from "@/lib/bookingEffects";
import { db } from "@/lib/db";
import { handOver } from "@/lib/handover";
import { noSuchBooking, withApiKey } from "@/lib/integrations/api";
import { ReassignBody } from "@/lib/integrations/apiShapes";
import { bookingPayload } from "@/lib/integrations/webhooks";
import { readJson } from "@/lib/security/http";

type Ctx = { params: Promise<{ id: string }> };

/** POST /api/v1/bookings/:id/reassign  { hostId, note? }  ->  im Team übergeben, mit allen Prüfungen und Mails */
export const POST = withApiKey<Ctx>(async (req, org, { params }, t) => {
  const parsed = ReassignBody.safeParse(await readJson(req));
  if (!parsed.success) return NextResponse.json({ error: t("Bitte Eingaben prüfen", "Please check your input"), issues: parsed.error.issues }, { status: 400 });
  const booking = await db.booking.findFirst({ where: { id: (await params).id, organizationId: org.id }, include: BOOKING_DETAILS });
  if (!booking) return noSuchBooking(t);
  return NextResponse.json({ data: bookingPayload(await handOver(booking, parsed.data.hostId, { name: org.name }, parsed.data.note)) });
});
