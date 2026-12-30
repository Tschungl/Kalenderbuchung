import { NextResponse } from "next/server";
import { openApi } from "@/lib/integrations/apiDocs";

/** GET /api/v1/openapi.json  ->  Beschreibung der REST-API für Programme. Ohne Schlüssel lesbar, es steht nichts über eine Organisation darin. */
export const GET = () => NextResponse.json(openApi(), { headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=3600" } });
