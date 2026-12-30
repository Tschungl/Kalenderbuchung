import type { Language } from "@prisma/client";
import { NextResponse } from "next/server";
import { durationsOf } from "@/lib/bookable";
import { db } from "@/lib/db";
import { askedQuestions } from "@/lib/intake";
import { withApiKey } from "@/lib/integrations/api";
import { langTag } from "@/lib/texts/voice";

/** GET /api/v1/event-types  ->  Meeting-Typen der Organisation */
export const GET = withApiKey(async (_req, org) => {
  const types = await db.eventType.findMany({
    where: { organizationId: org.id, archivedAt: null },
    include: { hosts: { orderBy: { id: "asc" }, include: { user: { select: { id: true, name: true, email: true } } } } },
    orderBy: { createdAt: "asc" },
  });
  const languageOf = (language: Language | null) => language && langTag(language);
  return NextResponse.json({
    data: types.map((t) => ({
      id: t.id,
      slug: t.slug,
      title: t.title,
      description: t.description,
      durationMin: t.durationMin,
      /** Alle Längen, unter denen Kunden wählen können */
      durations: durationsOf(t),
      /** Fester Zeitraum als erster und letzter Tag, null = laufend */
      bookableFrom: t.bookableFrom,
      bookableUntil: t.bookableUntil,
      mode: t.mode,
      locationType: t.locationType,
      active: t.active,
      listed: t.listed,
      requiresConfirmation: t.requiresConfirmation,
      /** Kunden suchen sich aus, bei wem der Termin ist */
      hostChoice: t.hostChoice,
      /** Plätze pro Termin. Ab zwei ist es ein Gruppentermin, den mehrere Kunden buchen. */
      seats: t.seats,
      /** null = wie im Browser des Kunden */
      language: languageOf(t.language ?? org.language),
      questions: askedQuestions(t.intake),
      bookingUrl: `/${org.slug}/${t.slug}`,
      hosts: t.hosts.map((h) => ({ ...h.user, required: h.required, weight: h.weight })),
    })),
  });
});
