import { NextResponse } from "next/server";
import { z } from "zod";
import { withDuration } from "@/lib/bookable";
import { db } from "@/lib/db";
import { createBookingWithAnswers } from "@/lib/booking";
import { askedQuestions } from "@/lib/intake";
import { loadEventTypeById } from "@/lib/slots";
import { noSuchDuration, withApiKey } from "@/lib/integrations/api";
import { bookingPayload } from "@/lib/integrations/webhooks";
import { readJson } from "@/lib/security/http";
import { readLanguage } from "@/lib/texts/voice";
import { bookingFields, dayOrInstantSchema, durationSchema, instantSchema } from "@/lib/validation";

const ListQuery = z.object({
  from: dayOrInstantSchema.optional(),
  to: dayOrInstantSchema.optional(),
  status: z.enum(["PENDING", "CONFIRMED", "CANCELLED", "DECLINED"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().max(200).optional(),
});

/** Merkt sich die letzte gelieferte Buchung. So fehlt beim Blättern nichts, auch wenn dazwischen gebucht wird. */
const toCursor = (b: { startTime: Date; id: string }) => Buffer.from(`${b.startTime.toISOString()}|${b.id}`).toString("base64url");
function parseCursor(cursor: string) {
  const [time, id] = Buffer.from(cursor, "base64url").toString().split("|");
  const start = instantSchema.safeParse(time);
  return start.success && /^[\w-]+$/.test(id ?? "") ? { startTime: start.data, id } : null;
}

/** GET /api/v1/bookings?from=&to=&status=&limit=&cursor=  ->  { data, nextCursor } */
export const GET = withApiKey(async (req, org) => {
  const parsed = ListQuery.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) return NextResponse.json({ error: "Ungültige Parameter", issues: parsed.error.issues }, { status: 400 });
  const { from, to, status, limit, cursor } = parsed.data;
  const after = cursor ? parseCursor(cursor) : undefined;
  if (after === null) return NextResponse.json({ error: "Ungültiger cursor" }, { status: 400 });
  const bookings = await db.booking.findMany({
    where: {
      organizationId: org.id,
      status,
      startTime: { gte: from, lt: to },
      ...(after && { AND: [{ startTime: { gte: after.startTime } }, { OR: [{ startTime: { gt: after.startTime } }, { id: { gt: after.id } }] }] }),
    },
    include: { attendees: true },
    orderBy: [{ startTime: "asc" }, { id: "asc" }],
    take: limit + 1,
  });
  const page = bookings.slice(0, limit);
  return NextResponse.json({ data: page.map(bookingPayload), nextCursor: bookings.length > limit ? toCursor(page[page.length - 1]) : null });
});

const CreateBody = z.object({ eventTypeId: z.string().min(1), durationMin: durationSchema.optional(), ...bookingFields, language: z.enum(["de", "en"]).optional() });

/**
 * POST /api/v1/bookings  ->  bucht wie die Buchungsseite (mit allen Prüfungen, auch der Pflichtfragen).
 * `durationMin` ist nur nötig, wenn der Termin nicht die übliche Länge haben soll. `language` ist die Sprache der Mails
 * an den Kunden, ohne Angabe die übliche des Meeting-Typs. Verlangt der eine Bestätigung, ist das Ergebnis eine Anfrage
 * (status PENDING).
 */
export const POST = withApiKey(async (req, org) => {
  const parsed = CreateBody.safeParse(await readJson(req));
  if (!parsed.success) return NextResponse.json({ error: "Bitte Eingaben prüfen", issues: parsed.error.issues }, { status: 400 });
  const { eventTypeId, durationMin, answers, language, ...data } = parsed.data;
  const found = await loadEventTypeById(eventTypeId);
  if (!found || found.organizationId !== org.id) {
    return NextResponse.json({ error: "Meeting-Typ nicht gefunden" }, { status: 404 });
  }
  const et = withDuration(found, durationMin);
  if (!et) return noSuchDuration(found);
  const known = new Set(askedQuestions(et.intake).map((q) => q.id));
  const unknown = Object.keys(answers).filter((id) => !known.has(id));
  if (unknown.length) return NextResponse.json({ error: `Diese Fragen gibt es nicht: ${unknown.join(", ")}` }, { status: 400 });
  const booking = await createBookingWithAnswers(et, { ...data, language: readLanguage(language) ?? undefined }, answers);
  const full = await db.booking.findUniqueOrThrow({ where: { id: booking.id }, include: { attendees: true } });
  return NextResponse.json({ data: bookingPayload(full) }, { status: 201 });
});
