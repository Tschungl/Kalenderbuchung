import { z } from "zod";
import { bookedResult } from "@/lib/bookedResult";
import { createBookingWithAnswers } from "@/lib/booking";
import { customerRoute } from "@/lib/customerRoute";
import { intakePlace, parseIntake } from "@/lib/intake";
import { negotiationAvailable } from "@/lib/negotiation/agent";
import { limited, pageLanguage, readJson } from "@/lib/security/http";
import { loadEventType } from "@/lib/slots";
import { CustomerError } from "@/lib/texts/errors";
import { bookingFields, issueText } from "@/lib/validation";

const Body = z.object({ org: z.string().min(1).max(80), event: z.string().min(1).max(80), ...bookingFields });

/** POST /api/bookings?lang=de  ->  Termin buchen */
export const POST = customerRoute("booking", async (req) => {
  const parsed = Body.safeParse(await readJson(req));
  if (!parsed.success) throw new CustomerError(issueText(parsed.error));
  const { org, event, answers, ...data } = parsed.data;
  // Dieselbe Adresse soll niemand mit Bestätigungen und Einladungen überschütten können
  for (const guest of [data.email, ...data.guests]) {
    const tooManyMails = limited(req, "bookingEmail", typeof guest === "string" ? guest : guest.email);
    if (tooManyMails) return tooManyMails;
  }

  const et = await loadEventType(org, event);
  if (!et) throw new CustomerError((tx) => tx.eventTypeGone, 404);
  // Fragen im Chat: Dann bucht der Assistent
  if (intakePlace(parseIntake(et.intake), negotiationAvailable()) === "chat") throw new CustomerError((tx) => tx.questionsInChat, 403);
  return bookedResult(await createBookingWithAnswers(et, { ...data, language: pageLanguage(req, et) }, answers));
});
