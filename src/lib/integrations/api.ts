import { NextResponse } from "next/server";
import { durationsOf } from "@/lib/bookable";
import { UserError } from "@/lib/formAction";
import { limited } from "@/lib/security/http";
import { CustomerError } from "@/lib/texts/errors";
import { teamTexts, type T } from "@/lib/texts/team";
import { browserLanguage } from "@/lib/texts/voice";
import { authenticateApiKey } from "./apiKeys";

type Org = NonNullable<Awaited<ReturnType<typeof authenticateApiKey>>>["org"];

/** Fehlermeldungen gibt es auf Englisch, wenn das Programm mit Accept-Language danach fragt. Ohne Angabe bleiben sie deutsch. */
export const apiTexts = (req: Request) => teamTexts(browserLanguage(req.headers.get("accept-language")));

/** Hülle für /api/v1-Routen: prüft den API-Schlüssel und seine Rechte und fängt Fehler einheitlich ab. */
export function withApiKey<C>(handler: (req: Request, org: Org, ctx: C, t: T) => Promise<Response>) {
  return async (req: Request, ctx: C) => {
    const t = apiTexts(req);
    const access = await authenticateApiKey(req);
    if (!access || access.expired) {
      const blocked = limited(req, "denied");
      if (blocked) return blocked;
      return NextResponse.json(
        { error: access ? t("Dieser API-Schlüssel ist abgelaufen", "This API key has expired") : t("Ungültiger oder fehlender API-Schlüssel (Authorization: Bearer kb_...)", "Invalid or missing API key (Authorization: Bearer kb_...)") },
        { status: 401, headers: { "WWW-Authenticate": "Bearer" } },
      );
    }
    const { org, readOnly } = access;
    const tooMany = limited(req, "api", org.id);
    if (tooMany) return tooMany;
    // Lesen heißt GET. So gilt die Grenze auch für jede Route, die noch dazukommt.
    if (readOnly && !["GET", "HEAD"].includes(req.method)) return NextResponse.json({ error: t("Dieser API-Schlüssel darf nur lesen", "This API key is read only") }, { status: 403 });
    try {
      return await handler(req, org, ctx, t);
    } catch (err) {
      if (err instanceof UserError) return NextResponse.json({ error: t(err.both) }, { status: err instanceof CustomerError ? err.status : 409 });
      console.error("[api/v1]", err);
      return NextResponse.json({ error: t("Unerwarteter Fehler", "Unexpected error") }, { status: 500 });
    }
  };
}

/** Kennung für Wiederholungen, siehe src/lib/bookOnce.ts. Der Entwurf des Standards setzt sie in Anführungszeichen, viele Programme lassen sie weg. */
export function readIdempotencyKey(req: Request): string | null {
  const key = req.headers.get("idempotency-key")?.trim().replace(/^"(.*)"$/, "$1");
  if (key && key.length > 255) throw new CustomerError((tx) => teamTexts(tx.locale === "de-DE" ? "DE" : "EN")("Der Idempotency-Key darf höchstens 255 Zeichen lang sein", "The Idempotency-Key can be at most 255 characters long"), 400);
  return key || null;
}

export const noSuchBooking = (t: T) => NextResponse.json({ error: t("Buchung nicht gefunden", "Booking not found") }, { status: 404 });

/** Antwort, wenn der Termin nicht bei dieser Person sein kann */
export const noSuchHost = (t: T) =>
  NextResponse.json({ error: t("Diese Person lässt sich hier nicht wählen. `hostId` gibt es nur bei Meeting-Typen mit `mode` ROUND_ROBIN und einem Platz, und zwar für alle, die dort unter `hosts` stehen", "This person can’t be chosen here. `hostId` only exists for meeting types with `mode` ROUND_ROBIN and one place, for everyone listed there under `hosts`") }, { status: 400 });

/** Antwort, wenn ein Meeting-Typ die gewünschte Länge nicht anbietet */
export const noSuchDuration = (et: Parameters<typeof durationsOf>[0], t: T) =>
  NextResponse.json({ error: t(`Diese Länge gibt es bei diesem Meeting-Typ nicht. Möglich sind: ${durationsOf(et).join(", ")}`, `This meeting type does not offer this length. Possible values: ${durationsOf(et).join(", ")}`) }, { status: 400 });
