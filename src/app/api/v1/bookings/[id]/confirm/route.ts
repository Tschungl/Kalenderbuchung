import { NextResponse } from "next/server";
import { noSuchBooking, withApiKey } from "@/lib/integrations/api";
import { bookingPayload } from "@/lib/integrations/webhooks";
import { confirmRequest, findRequest } from "@/lib/requests";

type Ctx = { params: Promise<{ id: string }> };

/** POST /api/v1/bookings/:id/confirm  ->  offene Anfrage bestätigen, der Termin kommt in die Kalender */
export const POST = withApiKey<Ctx>(async (_req, org, { params }) => {
  const request = await findRequest({ id: (await params).id, organizationId: org.id });
  if (!request) return noSuchBooking();
  return NextResponse.json({ data: bookingPayload(await confirmRequest(request)) });
});
