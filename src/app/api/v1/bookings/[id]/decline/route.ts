import { NextResponse } from "next/server";
import { z } from "zod";
import { withApiKey } from "@/lib/integrations/api";
import { bookingPayload } from "@/lib/integrations/webhooks";
import { declineRequest, findRequest } from "@/lib/requests";
import { readJson } from "@/lib/security/http";

type Ctx = { params: Promise<{ id: string }> };
const Body = z.object({ reason: z.string().max(500).optional() });

/** POST /api/v1/bookings/:id/decline  { reason? }  ->  offene Anfrage ablehnen, der Grund steht in der Mail an den Kunden */
export const POST = withApiKey<Ctx>(async (req, org, { params }) => {
  const parsed = Body.safeParse((await readJson(req)) ?? {});
  if (!parsed.success) return NextResponse.json({ error: "Der Grund ist zu lang (höchstens 500 Zeichen)." }, { status: 400 });
  const request = await findRequest({ id: (await params).id, organizationId: org.id });
  if (!request) return NextResponse.json({ error: "Buchung nicht gefunden" }, { status: 404 });
  return NextResponse.json({ data: bookingPayload(await declineRequest(request, { closedBy: "HOST", reason: parsed.data.reason })) });
});
