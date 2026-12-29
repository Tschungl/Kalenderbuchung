import { NextResponse } from "next/server";
import { BookingError, cancelBooking } from "@/lib/booking";
import { limited } from "@/lib/security/http";

/** POST /api/bookings/:token/cancel  ->  Termin per Verwaltungslink absagen */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const blocked = limited(req, "manage");
  if (blocked) return blocked;
  const { token } = await params;
  try {
    await cancelBooking(token);
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof BookingError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("[absagen]", err);
    return NextResponse.json({ error: "Unerwarteter Fehler" }, { status: 500 });
  }
}
