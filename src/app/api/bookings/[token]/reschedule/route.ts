import { NextResponse } from "next/server";
import { z } from "zod";
import { bookedResult } from "@/lib/bookedResult";
import { BookingError, rescheduleBooking } from "@/lib/booking";
import { db } from "@/lib/db";
import { limited, readJson } from "@/lib/security/http";
import { editorOf } from "@/lib/session";
import { instantSchema } from "@/lib/validation";

const Body = z.object({ start: instantSchema });

/** POST /api/bookings/:token/reschedule  { start }  ->  Termin per Verwaltungslink verschieben */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const blocked = limited(req, "manage");
  if (blocked) return blocked;
  const parsed = Body.safeParse(await readJson(req));
  if (!parsed.success) return NextResponse.json({ error: "Ungültige Zeit" }, { status: 400 });
  const { token } = await params;
  try {
    const booking = await db.booking.findUnique({ where: { manageToken: token }, select: { organizationId: true, hostId: true, coHostIds: true } });
    const byTeam = !!booking && !!(await editorOf(booking));
    return NextResponse.json(bookedResult(await rescheduleBooking(token, parsed.data.start, { byTeam })));
  } catch (err) {
    if (err instanceof BookingError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("[verschieben]", err);
    return NextResponse.json({ error: "Unerwarteter Fehler" }, { status: 500 });
  }
}
