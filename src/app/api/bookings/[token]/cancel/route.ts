import { NextResponse } from "next/server";
import { z } from "zod";
import { BookingError, cancelBooking } from "@/lib/booking";
import { limited, readJson } from "@/lib/security/http";

const Body = z.object({ reason: z.string().trim().max(500).optional() });

/** POST /api/bookings/:token/cancel  { reason? }  ->  Termin per Verwaltungslink absagen */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const blocked = limited(req, "manage");
  if (blocked) return blocked;
  const parsed = Body.safeParse((await readJson(req)) ?? {});
  if (!parsed.success) return NextResponse.json({ error: "Der Grund ist zu lang (höchstens 500 Zeichen)." }, { status: 400 });
  const { token } = await params;
  try {
    await cancelBooking(token, parsed.data);
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof BookingError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("[absagen]", err);
    return NextResponse.json({ error: "Unerwarteter Fehler" }, { status: 500 });
  }
}
