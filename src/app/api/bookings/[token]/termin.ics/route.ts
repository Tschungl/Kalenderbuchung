import { calendarFile } from "@/lib/calendarLinks";
import { customerRoute } from "@/lib/customerRoute";
import { db } from "@/lib/db";
import { CustomerError } from "@/lib/texts/errors";

/** GET /api/bookings/:token/termin.ics  ->  Kalenderdatei zu einer Buchung */
export const GET = customerRoute("manage", async (_req, { params }: { params: Promise<{ token: string }> }) => {
  const booking = await db.booking.findUnique({
    where: { manageToken: (await params).token },
    include: { eventType: true, attendees: true, organization: { select: { name: true, companyName: true, salutation: true } } },
  });
  if (booking?.status !== "CONFIRMED") throw new CustomerError((tx) => tx.bookingNotFound, 404);
  return new Response(calendarFile(booking), {
    // „inline“: Das iPhone bietet den Termin dann direkt zum Hinzufügen an, statt ihn als Datei abzulegen
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": `inline; filename="${booking.language === "EN" ? "appointment" : "termin"}.ics"` },
  });
});
