import { NextResponse } from "next/server";
import { BOOKING_DETAILS } from "@/lib/bookingEffects";
import { db } from "@/lib/db";
import { noSuchBooking, withApiKey } from "@/lib/integrations/api";
import { NoShowBody } from "@/lib/integrations/apiShapes";
import { bookingPayload } from "@/lib/integrations/webhooks";
import { setNoShow } from "@/lib/noShow";
import { readJson } from "@/lib/security/http";

type Ctx = { params: Promise<{ id: string }> };

/** POST /api/v1/bookings/:id/no-show  { noShow? }  ->  Kunde nicht erschienen, `false` nimmt es zurück */
export const POST = withApiKey<Ctx>(async (req, org, { params }, t) => {
  const parsed = NoShowBody.safeParse((await readJson(req)) ?? {});
  if (!parsed.success) return NextResponse.json({ error: t("`noShow` ist true oder false", "`noShow` must be true or false") }, { status: 400 });
  const find = async () => db.booking.findFirst({ where: { id: (await params).id, organizationId: org.id }, include: BOOKING_DETAILS });
  const booking = await find();
  if (!booking) return noSuchBooking(t);
  await setNoShow(booking, parsed.data.noShow);
  return NextResponse.json({ data: bookingPayload((await find()) ?? booking) });
});
