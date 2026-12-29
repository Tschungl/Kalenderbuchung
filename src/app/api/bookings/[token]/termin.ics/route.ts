import { NextResponse } from "next/server";
import { calendarFile } from "@/lib/calendarLinks";
import { db } from "@/lib/db";
import { limited } from "@/lib/security/http";

/** GET /api/bookings/:token/termin.ics  ->  Kalenderdatei zu einer Buchung */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const blocked = limited(req, "manage");
  if (blocked) return blocked;
  const booking = await db.booking.findUnique({
    where: { manageToken: (await params).token },
    include: { eventType: true, organization: { select: { name: true } } },
  });
  if (booking?.status !== "CONFIRMED") return NextResponse.json({ error: "Diesen Termin gibt es nicht mehr." }, { status: 404 });
  return new Response(calendarFile(booking), {
    // „inline“: Das iPhone bietet den Termin dann direkt zum Hinzufügen an, statt ihn als Datei abzulegen
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'inline; filename="termin.ics"' },
  });
}
