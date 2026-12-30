import { NextResponse } from "next/server";
import { withDuration } from "@/lib/bookable";
import { getOffers, loadEventTypeById, onlyAt } from "@/lib/slots";
import { noSuchDuration, noSuchHost, withApiKey } from "@/lib/integrations/api";
import { SlotsQuery } from "@/lib/integrations/apiShapes";
import { isGroup } from "@/lib/seats";
import { wishFor } from "@/lib/wish";

/**
 * GET /api/v1/slots?eventTypeId=...&from=ISO&to=ISO&durationMin=60&hostId=...  ->  freie Zeiten
 * Ohne `durationMin` für die übliche Länge, ohne `hostId` bei irgendwem aus dem Team
 */
export const GET = withApiKey(async (req, org) => {
  const parsed = SlotsQuery.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) return NextResponse.json({ error: "Ungültige Parameter", issues: parsed.error.issues }, { status: 400 });
  const { eventTypeId, from, to, durationMin, hostId } = parsed.data;
  if (to.getTime() - from.getTime() > 42 * 24 * 3600_000) {
    return NextResponse.json({ error: "Zeitraum zu groß (max. 6 Wochen)" }, { status: 400 });
  }
  const found = await loadEventTypeById(eventTypeId);
  if (!found || found.organizationId !== org.id) {
    return NextResponse.json({ error: "Meeting-Typ nicht gefunden" }, { status: 404 });
  }
  const et = withDuration(found, durationMin);
  if (!et) return noSuchDuration(found);
  const { onlyHosts } = wishFor(et, hostId);
  if (hostId && !onlyHosts) return noSuchHost();
  const slots = await getOffers(onlyAt(et, onlyHosts), from, to);
  // Freie Plätze gibt es nur bei Gruppenterminen
  return NextResponse.json({ data: slots.map((s) => ({ start: s.start.toISOString(), end: s.end.toISOString(), seatsLeft: isGroup(et) ? s.seats : undefined })) });
});
