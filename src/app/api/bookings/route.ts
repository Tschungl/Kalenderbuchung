import { randomUUID } from "node:crypto";
import { z } from "zod";
import { withDuration } from "@/lib/bookable";
import { bookedResult } from "@/lib/bookedResult";
import { bookOnce, fingerprint } from "@/lib/bookOnce";
import { createBookingWithAnswers } from "@/lib/booking";
import { customerRoute } from "@/lib/customerRoute";
import { intakePlace, parseIntake } from "@/lib/intake";
import { negotiationAvailable } from "@/lib/negotiation/agent";
import { checkSolution } from "@/lib/security/botCheck";
import { limited, pageLanguage, readJson } from "@/lib/security/http";
import { loadEventType } from "@/lib/slots";
import { CustomerError } from "@/lib/texts/errors";
import { bookingFields, durationSchema, issueText, proofSchema } from "@/lib/validation";
import { readWish } from "@/lib/wish";

const Body = z.object({
  org: z.string().min(1).max(80),
  event: z.string().min(1).max(80),
  duration: durationSchema.optional(),
  /** Vom Kunden ausgesuchte Person */
  host: z.string().max(100).optional(),
  /** Zufällige Kennung des Formulars. Kommt dieselbe Buchung noch einmal, bleibt es bei einem Termin. */
  key: z.string().min(16).max(64).optional(),
  proof: proofSchema,
  ...bookingFields,
});

/** POST /api/bookings?lang=de  ->  Termin buchen */
export const POST = customerRoute("booking", async (req) => {
  const parsed = Body.safeParse(await readJson(req));
  if (!parsed.success) throw new CustomerError(issueText(parsed.error));
  const { key, proof, ...request } = parsed.data;
  const { org, event, duration, host, answers, ...data } = request;
  // Vor dem Zählen der Adressen: Sonst könnte ein Bot fremde Adressen aussperren
  checkSolution(proof, fingerprint(key ?? randomUUID(), request));
  // Dieselbe Adresse soll niemand mit Bestätigungen und Einladungen überschütten können
  for (const guest of [data.email, ...data.guests]) {
    const tooManyMails = limited(req, "bookingEmail", typeof guest === "string" ? guest : guest.email);
    if (tooManyMails) return tooManyMails;
  }

  const found = await loadEventType(org, event);
  if (!found) throw new CustomerError((tx) => tx.eventTypeGone, 404);
  const et = withDuration(found, duration);
  if (!et) throw new CustomerError((tx) => tx.durationGone);
  // Fragen im Chat: Dann bucht der Assistent
  if (intakePlace(parseIntake(et.intake), negotiationAvailable()) === "chat") throw new CustomerError((tx) => tx.questionsInChat, 403);
  const booking = await bookOnce(key, request, (requestKey) =>
    createBookingWithAnswers(et, { ...data, language: pageLanguage(req, et) }, answers, { ...readWish(et, host), byCustomer: true, requestKey }),
  );
  return bookedResult(booking);
});
