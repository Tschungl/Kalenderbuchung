import { NextResponse } from "next/server";
import { at, noteBooking } from "@/lib/activity";
import { noSuchBooking, withApiKey } from "@/lib/integrations/api";
import { bookingPayload } from "@/lib/integrations/webhooks";
import { confirmRequest, findRequest } from "@/lib/requests";
import { both } from "@/lib/texts/team";

type Ctx = { params: Promise<{ id: string }> };

/** POST /api/v1/bookings/:id/confirm  ->  offene Anfrage bestätigen, der Termin kommt in die Kalender */
export const POST = withApiKey<Ctx>(async (_req, org, { params }, t) => {
  const request = await findRequest({ id: (await params).id, organizationId: org.id });
  if (!request) return noSuchBooking(t);
  const confirmed = await confirmRequest(request);
  await noteBooking(request, {}, both(`hat die Anfrage für den ${at(request.startTime)} bestätigt`, `confirmed the request for ${at(request.startTime)}`));
  return NextResponse.json({ data: bookingPayload(confirmed) });
});
