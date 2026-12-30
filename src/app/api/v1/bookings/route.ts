import { NextResponse } from "next/server";
import { withDuration } from "@/lib/bookable";
import { db } from "@/lib/db";
import { createBookingWithAnswers } from "@/lib/booking";
import { bookOnce } from "@/lib/bookOnce";
import { askedQuestions } from "@/lib/intake";
import { loadEventTypeById } from "@/lib/slots";
import { noSuchDuration, noSuchHost, readIdempotencyKey, withApiKey } from "@/lib/integrations/api";
import { BookingsQuery, CreateBody } from "@/lib/integrations/apiShapes";
import { bookingPayload } from "@/lib/integrations/webhooks";
import { readJson } from "@/lib/security/http";
import { readLanguage } from "@/lib/texts/voice";
import { instantSchema } from "@/lib/validation";
import { wishFor } from "@/lib/wish";

/** Merkt sich die letzte gelieferte Buchung. So fehlt beim Blättern nichts, auch wenn dazwischen gebucht wird. */
const toCursor = (b: { startTime: Date; id: string }) => Buffer.from(`${b.startTime.toISOString()}|${b.id}`).toString("base64url");
function parseCursor(cursor: string) {
  const [time, id] = Buffer.from(cursor, "base64url").toString().split("|");
  const start = instantSchema.safeParse(time);
  return start.success && /^[\w-]+$/.test(id ?? "") ? { startTime: start.data, id } : null;
}

/** GET /api/v1/bookings?from=&to=&status=&eventTypeId=&hostId=&email=&limit=&cursor=  ->  { data, nextCursor } */
export const GET = withApiKey(async (req, org, _ctx, t) => {
  const parsed = BookingsQuery.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) return NextResponse.json({ error: t("Ungültige Parameter", "Invalid parameters"), issues: parsed.error.issues }, { status: 400 });
  const { from, to, status, eventTypeId, hostId, email, limit, cursor } = parsed.data;
  const after = cursor ? parseCursor(cursor) : undefined;
  if (after === null) return NextResponse.json({ error: t("Ungültiger cursor", "Invalid cursor") }, { status: 400 });
  const bookings = await db.booking.findMany({
    where: {
      organizationId: org.id,
      status,
      eventTypeId,
      startTime: { gte: from, lt: to },
      ...(email && { attendees: { some: { email } } }),
      AND: [
        hostId ? { OR: [{ hostId }, { coHostIds: { has: hostId } }] } : {},
        after ? { startTime: { gte: after.startTime }, OR: [{ startTime: { gt: after.startTime } }, { id: { gt: after.id } }] } : {},
      ],
    },
    include: { attendees: true },
    orderBy: [{ startTime: "asc" }, { id: "asc" }],
    take: limit + 1,
  });
  const page = bookings.slice(0, limit);
  return NextResponse.json({ data: page.map(bookingPayload), nextCursor: bookings.length > limit ? toCursor(page[page.length - 1]) : null });
});

/**
 * POST /api/v1/bookings  ->  bucht wie die Buchungsseite (mit allen Prüfungen, auch der Pflichtfragen).
 * `durationMin` ist nur nötig, wenn der Termin nicht die übliche Länge haben soll, `hostId`, wenn er bei einer bestimmten
 * Person aus dem Team sein soll. `language` ist die Sprache der Mails an den Kunden, ohne Angabe die übliche des
 * Meeting-Typs. Verlangt der eine Bestätigung, ist das Ergebnis eine Anfrage (status PENDING). Mit der Kopfzeile
 * `Idempotency-Key` darf dieselbe Buchung mehrmals ankommen, es bleibt bei einem Termin.
 */
export const POST = withApiKey(async (req, org, _ctx, t) => {
  const key = readIdempotencyKey(req);
  const parsed = CreateBody.safeParse(await readJson(req));
  if (!parsed.success) return NextResponse.json({ error: t("Bitte Eingaben prüfen", "Please check your input"), issues: parsed.error.issues }, { status: 400 });
  const { eventTypeId, durationMin, hostId, answers, language, ...data } = parsed.data;
  const found = await loadEventTypeById(eventTypeId);
  if (!found || found.organizationId !== org.id) {
    return NextResponse.json({ error: t("Meeting-Typ nicht gefunden", "Meeting type not found") }, { status: 404 });
  }
  const et = withDuration(found, durationMin);
  if (!et) return noSuchDuration(found, t);
  const wish = wishFor(et, hostId);
  if (hostId && !wish.onlyHosts) return noSuchHost(t);
  const known = new Set(askedQuestions(et.intake).map((q) => q.id));
  const unknown = Object.keys(answers).filter((id) => !known.has(id));
  if (unknown.length) return NextResponse.json({ error: t(`Diese Fragen gibt es nicht: ${unknown.join(", ")}`, `These questions do not exist: ${unknown.join(", ")}`) }, { status: 400 });
  const booking = await bookOnce(key, [org.id, parsed.data], (requestKey) =>
    createBookingWithAnswers(et, { ...data, language: readLanguage(language) ?? undefined }, answers, { ...wish, requestKey }),
  );
  const full = await db.booking.findUniqueOrThrow({ where: { id: booking.id }, include: { attendees: true } });
  return NextResponse.json({ data: bookingPayload(full) }, { status: 201 });
});
