import { z } from "zod";
import { cancelBooking } from "@/lib/booking";
import { customerRoute } from "@/lib/customerRoute";
import { readJson } from "@/lib/security/http";
import { CustomerError } from "@/lib/texts/errors";

const Body = z.object({ reason: z.string().trim().max(500).optional() });

/** POST /api/bookings/:token/cancel  { reason? }  ->  Termin per Verwaltungslink absagen */
export const POST = customerRoute("manage", async (req, { params }: { params: Promise<{ token: string }> }) => {
  const parsed = Body.safeParse((await readJson(req)) ?? {});
  if (!parsed.success) throw new CustomerError((tx) => tx.reasonTooLong);
  await cancelBooking((await params).token, parsed.data);
  return { ok: true };
});
