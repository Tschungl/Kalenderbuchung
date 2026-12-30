import { createHash } from "crypto";
import { BOOKING_DETAILS, type BookingDetails } from "@/lib/bookingEffects";
import { db } from "@/lib/db";
import { inTurn } from "@/lib/parallel";
import { CustomerError } from "@/lib/texts/errors";
import { finishNow } from "@/lib/unfinished";

/**
 * Bucht höchstens einmal. Geht auf dem Handy die Verbindung verloren, weiß der Kunde nicht, ob die Buchung noch ankam. Sein
 * Browser schickt sie deshalb mit derselben Kennung noch einmal, und dann kommt der Termin von damals zurück, statt dass die
 * eigene Zeit als vergeben gilt oder ein zweiter Termin entsteht.
 *
 * Zur Kennung gehört der ganze Inhalt der Anfrage: Mit einer anderen Zeit oder einer anderen Adresse ist es eine andere.
 */
export async function bookOnce(key: string | null | undefined, request: unknown, book: (requestKey?: string) => Promise<BookingDetails>): Promise<BookingDetails> {
  if (!key) return book();
  const requestKey = fingerprint(key, request);
  // Ist der erste Versuch noch nicht fertig, wartet der zweite auf ihn
  return inTurn(`buchen ${requestKey}`, async () => {
    const booked = await before(requestKey);
    if (booked) return booked;
    try {
      return await book(requestKey);
    } catch (err) {
      // Läuft die App auf mehreren Servern, war der erste Versuch vielleicht auf einem anderen schneller
      const elsewhere = await before(requestKey);
      if (elsewhere) return elsewhere;
      throw err;
    }
  });
}

export const fingerprint = (key: string, request: unknown) => createHash("sha256").update(JSON.stringify([key, request])).digest("base64url");

async function before(requestKey: string) {
  const booking = await db.booking.findUnique({ where: { requestKey }, include: BOOKING_DETAILS });
  if (!booking) return null;
  if (booking.status === "CANCELLED" || booking.status === "DECLINED") throw new CustomerError((tx) => tx.bookingCancelled, 409);
  return finishNow(booking);
}
