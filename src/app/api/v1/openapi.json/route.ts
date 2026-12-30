import { NextResponse } from "next/server";
import { openApi } from "@/lib/integrations/apiDocs";
import { teamTexts } from "@/lib/texts/team";
import { readLanguage } from "@/lib/texts/voice";

/** GET /api/v1/openapi.json  ->  Beschreibung der REST-API für Programme. Mit `?lang=en` auf Englisch. Ohne Schlüssel lesbar, es steht nichts über eine Organisation darin. */
export const GET = (req: Request) => NextResponse.json(openApi(teamTexts(readLanguage(new URL(req.url).searchParams.get("lang")) ?? "DE")), { headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=3600" } });
