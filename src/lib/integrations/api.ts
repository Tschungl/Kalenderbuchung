import { NextResponse } from "next/server";
import { BookingError } from "@/lib/booking";
import { limited } from "@/lib/security/http";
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
      if (err instanceof BookingError) return NextResponse.json({ error: err.message }, { status: err.status });
      console.error("[api/v1]", err);
      return NextResponse.json({ error: "Unerwarteter Fehler" }, { status: 500 });
    }
  };
}
