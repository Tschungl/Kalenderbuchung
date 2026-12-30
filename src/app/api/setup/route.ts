import { NextResponse } from "next/server";
import { safeEqual } from "@/lib/security/crypto";
import { limited, readJson } from "@/lib/security/http";
import { checkSetup, echoFor, setupToken } from "@/lib/setupCheck";
import { emailSchema } from "@/lib/validation";

const denied = (req: Request) => limited(req, "denied") ?? NextResponse.json({ error: "Nicht autorisiert" }, { status: 401 });

/** POST /api/setup  { mail? }  ->  Einrichtungsprüfung für pruefen.mjs. Mit `mail` geht eine Test-Mail dorthin. */
export async function POST(req: Request) {
  if (!process.env.AUTH_SECRET || !safeEqual(req.headers.get("authorization") ?? "", `Bearer ${setupToken()}`)) return denied(req);
  const mail = emailSchema.optional().safeParse(((await readJson(req)) as { mail?: unknown } | null)?.mail);
  if (!mail.success) return NextResponse.json({ error: "Das ist keine gültige E-Mail-Adresse" }, { status: 400 });
  return NextResponse.json({ checks: await checkSetup({ testMail: mail.data }) });
}

/** GET /api/setup?echo=…  ->  Antwort auf den Aufruf, mit dem die Prüfung ihre eigene öffentliche Adresse testet */
export function GET(req: Request) {
  const echo = echoFor(new URL(req.url).searchParams.get("echo") ?? "", req.headers);
  return echo ? NextResponse.json(echo) : denied(req);
}
