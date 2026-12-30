import { NextResponse } from "next/server";
import { z } from "zod";
import { withDuration } from "@/lib/bookable";
import { getOffers, loadEventTypeById } from "@/lib/slots";
import { noSuchDuration, withApiKey } from "@/lib/integrations/api";
import { isGroup } from "@/lib/seats";
import { dayOrInstantSchema, durationSchema } from "@/lib/validation";

const Query = z.object({ eventTypeId: z.string().min(1), from: dayOrInstantSchema, to: dayOrInstantSchema, durationMin: z.coerce.number().pipe(durationSchema).optional() });

/** GET /api/v1/slots?eventTypeId=...&from=ISO&to=ISO&durationMin=60  ->  freie Zeiten, ohne `durationMin` für die übliche Länge */
export const GET = withApiKey(async (req, org) => {
  const parsed = Query.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) return NextResponse.json({ error: "Ungültige Parameter", issues: parsed.error.issues }, { status: 400 });
  const { eventTypeId, from, to, durationMin } = parsed.data;
  if (to.getTime() - from.getTime() > 42 * 24 * 3600_000) {
    return NextResponse.json({ error: "Zeitraum zu groß (max. 6 Wochen)" }, { status: 400 });
  }
  const found = await loadEventTypeById(eventTypeId);
  if (!found || found.organizationId !== org.id) {
    return NextResponse.json({ error: "Meeting-Typ nicht gefunden" }, { status: 404 });
  }
  const et = withDuration(found, durationMin);
  if (!et) return noSuchDuration(found);
  const slots = await getOffers(et, from, to);
  // Freie Plätze gibt es nur bei Gruppenterminen
  return NextResponse.json({ data: slots.map((s) => ({ start: s.start.toISOString(), end: s.end.toISOString(), seatsLeft: isGroup(et) ? s.seats : undefined })) });
});
