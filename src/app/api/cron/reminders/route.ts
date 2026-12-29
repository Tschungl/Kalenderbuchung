import { NextResponse } from "next/server";
import { runBackgroundWork } from "@/lib/loop";
import { safeEqual } from "@/lib/security/crypto";
import { limited } from "@/lib/security/http";

/**
 * Hintergrundarbeit von außen anstoßen: Erinnerungen und noch offene Mails, Webhooks und Absagen.
 * Nur nötig, wenn DISABLE_REMINDER_LOOP=1 gesetzt ist. Aufruf mit "Authorization: Bearer <CRON_SECRET>".
 */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !safeEqual(req.headers.get("authorization") ?? "", `Bearer ${secret}`)) {
    return limited(req, "denied") ?? NextResponse.json({ error: "Nicht autorisiert" }, { status: 401 });
  }
  return NextResponse.json(await runBackgroundWork());
}
