import { NextResponse } from "next/server";
import { z } from "zod";
import { BookingError, createBooking } from "@/lib/booking";
import { negotiationAvailable } from "@/lib/negotiation/agent";
import { intakeActive, parseIntake } from "@/lib/negotiation/intake";
import { limited, readJson } from "@/lib/security/http";
import { loadEventType } from "@/lib/slots";
import { bookingFields, issueMessage } from "@/lib/validation";

const Body = z.object({ org: z.string().min(1).max(80), event: z.string().min(1).max(80), ...bookingFields });

/** POST /api/bookings  ->  Termin buchen */
export async function POST(req: Request) {
  const blocked = limited(req, "booking");
  if (blocked) return blocked;
  const parsed = Body.safeParse(await readJson(req));
  if (!parsed.success) return NextResponse.json({ error: issueMessage(parsed.error) }, { status: 400 });
  const { org, event, ...data } = parsed.data;
  // Dieselbe Adresse soll niemand mit Bestätigungsmails überschütten können
  const tooManyMails = limited(req, "bookingEmail", data.email.toLowerCase());
  if (tooManyMails) return tooManyMails;

  const et = await loadEventType(org, event);
  if (!et) return NextResponse.json({ error: "Meeting-Typ nicht gefunden" }, { status: 404 });
  // Mit KI-Vorabfragen läuft die Buchung über den Assistenten (nur wenn der eingerichtet ist)
  if (intakeActive(parseIntake(et.intake)) && negotiationAvailable()) {
    return NextResponse.json({ error: "Für diesen Termin bitte zuerst die Fragen im Chat beantworten." }, { status: 403 });
  }

  try {
    const booking = await createBooking(et, data);
    return NextResponse.json({
      id: booking.id,
      start: booking.startTime,
      end: booking.endTime,
      meetingUrl: booking.meetingUrl,
      manageToken: booking.manageToken,
    });
  } catch (err) {
    if (err instanceof BookingError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("[buchen]", err);
    return NextResponse.json({ error: "Unerwarteter Fehler" }, { status: 500 });
  }
}
