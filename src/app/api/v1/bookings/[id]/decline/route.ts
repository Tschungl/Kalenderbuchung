import { NextResponse } from "next/server";
import { noSuchBooking, withApiKey } from "@/lib/integrations/api";
import { DeclineBody } from "@/lib/integrations/apiShapes";
import { bookingPayload } from "@/lib/integrations/webhooks";
import { declineRequest, findRequest } from "@/lib/requests";
import { readJson } from "@/lib/security/http";

type Ctx = { params: Promise<{ id: string }> };

/** POST /api/v1/bookings/:id/decline  { reason? }  ->  offene Anfrage ablehnen, der Grund steht in der Mail an den Kunden */
export const POST = withApiKey<Ctx>(async (req, org, { params }) => {
  const parsed = DeclineBody.safeParse((await readJson(req)) ?? {});
  if (!parsed.success) return NextResponse.json({ error: "Der Grund ist zu lang (höchstens 500 Zeichen)." }, { status: 400 });
  const request = await findRequest({ id: (await params).id, organizationId: org.id });
  if (!request) return noSuchBooking();
  return NextResponse.json({ data: bookingPayload(await declineRequest(request, { closedBy: "HOST", reason: parsed.data.reason })) });
});
