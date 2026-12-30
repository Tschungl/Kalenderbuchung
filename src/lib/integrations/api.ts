import { NextResponse } from "next/server";
import { durationsOf } from "@/lib/bookable";
import { UserError } from "@/lib/formAction";
import { limited } from "@/lib/security/http";
import { CustomerError } from "@/lib/texts/errors";
import { authenticateApiKey } from "./apiKeys";

type Org = NonNullable<Awaited<ReturnType<typeof authenticateApiKey>>>;

/** Hülle für /api/v1-Routen: prüft den API-Schlüssel und fängt Fehler einheitlich ab. */
export function withApiKey<C>(handler: (req: Request, org: Org, ctx: C) => Promise<Response>) {
  return async (req: Request, ctx: C) => {
    const org = await authenticateApiKey(req);
    if (!org) {
      const blocked = limited(req, "denied");
      if (blocked) return blocked;
      return NextResponse.json(
        { error: "Ungültiger oder fehlender API-Schlüssel (Authorization: Bearer kb_...)" },
        { status: 401, headers: { "WWW-Authenticate": "Bearer" } },
      );
    }
    const tooMany = limited(req, "api", org.id);
    if (tooMany) return tooMany;
    try {
      return await handler(req, org, ctx);
    } catch (err) {
      if (err instanceof UserError) return NextResponse.json({ error: err.message }, { status: err instanceof CustomerError ? err.status : 409 });
      console.error("[api/v1]", err);
      return NextResponse.json({ error: "Unerwarteter Fehler" }, { status: 500 });
    }
  };
}

/** Kennung für Wiederholungen, siehe src/lib/bookOnce.ts. Der Entwurf des Standards setzt sie in Anführungszeichen, viele Programme lassen sie weg. */
export function readIdempotencyKey(req: Request): string | null {
  const key = req.headers.get("idempotency-key")?.trim().replace(/^"(.*)"$/, "$1");
  if (key && key.length > 255) throw new CustomerError(() => "Der Idempotency-Key darf höchstens 255 Zeichen lang sein", 400);
  return key || null;
}

export const noSuchBooking = () => NextResponse.json({ error: "Buchung nicht gefunden" }, { status: 404 });

/** Antwort, wenn der Termin nicht bei dieser Person sein kann */
export const noSuchHost = () =>
  NextResponse.json({ error: "Diese Person lässt sich hier nicht wählen. `hostId` gibt es nur bei Meeting-Typen mit `mode` ROUND_ROBIN und einem Platz, und zwar für alle, die dort unter `hosts` stehen" }, { status: 400 });

/** Antwort, wenn ein Meeting-Typ die gewünschte Länge nicht anbietet */
export const noSuchDuration = (et: Parameters<typeof durationsOf>[0]) =>
  NextResponse.json({ error: `Diese Länge gibt es bei diesem Meeting-Typ nicht. Möglich sind: ${durationsOf(et).join(", ")}` }, { status: 400 });
