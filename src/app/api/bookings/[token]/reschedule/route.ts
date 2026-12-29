import { NextResponse } from "next/server";
import { z } from "zod";
import { BookingError, rescheduleBooking } from "@/lib/booking";
import { limited, readJson } from "@/lib/security/http";
import { instantSchema } from "@/lib/validation";

const Body = z.object({ start: instantSchema });

/** POST /api/bookings/:token/reschedule  { start }  ->  Termin per Verwaltungslink verschieben */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const blocked = limited(req, "manage");
  if (blocked) return blocked;
  const parsed = Body.safeParse(await readJson(req));
  if (!parsed.success) return NextResponse.json({ error: "Ungültige Zeit" }, { status: 400 });
  try {
    const booking = await rescheduleBooking((await params).token, parsed.data.start);
    return NextResponse.json({
      start: booking.startTime,
      meetingUrl: booking.meetingUrl,
      manageToken: booking.manageToken,
    });
  } catch (err) {
    if (err instanceof BookingError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("[verschieben]", err);
    return NextResponse.json({ error: "Unerwarteter Fehler" }, { status: 500 });
  }
}
