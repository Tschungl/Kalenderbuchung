import { NextResponse } from "next/server";
import { z } from "zod";
import { movedBooking } from "@/lib/booking";
import { OPEN_STATUS } from "@/lib/bookingStatus";
import { db } from "@/lib/db";
import { groupTimes, teamTimes } from "@/lib/entry";
import { limited } from "@/lib/security/http";
import { MAX_RANGE_DAYS, getStartTimes, loadEventType, loadEventTypeOf } from "@/lib/slots";
import { instantSchema } from "@/lib/validation";

const Query = z.object({
  org: z.string().min(1).max(80),
  event: z.string().min(1).max(80),
  from: instantSchema,
  to: instantSchema,
  /** Verwaltungs-Link eines Termins, der verschoben wird: seine bisherige Zeit zählt als frei */
  move: z.string().max(100).optional(),
  /** Das angemeldete Team trägt selbst ein: ein bestimmter Gastgeber oder „alle“ */
  team: z.string().max(100).optional(),
  /** Das angemeldete Team verschiebt einen ganzen Gruppentermin */
  group: z.string().max(100).optional(),
});

/** Wessen Zeiten gefragt sind und welcher Termin dabei als frei zählt */
async function asked({ org, event, move, team, group }: z.infer<typeof Query>) {
  if (group) return groupTimes(org, group);
  const moved = move ? await db.booking.findUnique({ where: { manageToken: move, status: { in: OPEN_STATUS } } }) : null;
  const et = team ? await teamTimes(org, event, team, moved) : moved ? await loadEventTypeOf(moved) : await loadEventType(org, event);
  return et && { et, moved: moved ? await movedBooking(moved) : undefined };
}

/** GET /api/slots?org=...&event=...&from=ISO&to=ISO&move=...&team=...&group=...  ->  freie Startzeiten als Minuten seit 1970 */
export async function GET(req: Request) {
  const blocked = limited(req, "slots");
  if (blocked) return blocked;
  const parsed = Query.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) return NextResponse.json({ error: "Ungültige Parameter" }, { status: 400 });
  const { from, to } = parsed.data;
  if (to.getTime() - from.getTime() > MAX_RANGE_DAYS * 24 * 3600_000 + 3600_000) {
    return NextResponse.json({ error: "Zeitraum zu groß (max. 6 Wochen)" }, { status: 400 });
  }
  const times = await asked(parsed.data);
  if (!times) return NextResponse.json({ error: "Meeting-Typ nicht gefunden" }, { status: 404 });
  return NextResponse.json(await getStartTimes(times.et, from, to, times.moved));
}
