import { NextResponse } from "next/server";
import { z } from "zod";
import { withDuration } from "@/lib/bookable";
import { teamTimes } from "@/lib/entry";
import { limited } from "@/lib/security/http";
import { checkDates } from "@/lib/series";
import { MAX_SERIES } from "@/lib/seriesDates";
import { instantSchema } from "@/lib/validation";

const Query = z.object({
  org: z.string().min(1).max(80),
  event: z.string().min(1).max(80),
  /** Ein bestimmter Gastgeber oder „alle“ */
  team: z.string().min(1).max(100),
  duration: z.coerce.number().int(),
  at: z.array(instantSchema).min(1).max(MAX_SERIES),
});

/** GET /api/slots/at?org=...&event=...&team=...&duration=60&at=ISO&at=ISO  ->  ob das angemeldete Team zu diesen Zeiten frei ist */
export async function GET(req: Request) {
  const blocked = limited(req, "slots");
  if (blocked) return blocked;
  const params = new URL(req.url).searchParams;
  const parsed = Query.safeParse({ ...Object.fromEntries(params), at: params.getAll("at") });
  if (!parsed.success) return NextResponse.json({ error: "Ungültige Parameter" }, { status: 400 });
  const { org, event, team, duration, at } = parsed.data;
  const usual = await teamTimes(org, event, team, null);
  const et = usual && withDuration(usual, duration);
  if (!et) return NextResponse.json({ error: "Meeting-Typ nicht gefunden" }, { status: 404 });
  return NextResponse.json({ dates: await checkDates(et, at) });
}
