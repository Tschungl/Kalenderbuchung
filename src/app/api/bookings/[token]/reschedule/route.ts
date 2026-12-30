import { z } from "zod";
import { bookedResult } from "@/lib/bookedResult";
import { rescheduleBooking } from "@/lib/booking";
import { customerRoute } from "@/lib/customerRoute";
import { db } from "@/lib/db";
import { readJson } from "@/lib/security/http";
import { editorOf } from "@/lib/session";
import { CustomerError } from "@/lib/texts/errors";
import { instantSchema } from "@/lib/validation";

const Body = z.object({ start: instantSchema, /** Neu gewählte Person, leer = egal */ host: z.string().max(100).optional() });

/** POST /api/bookings/:token/reschedule  { start, host? }  ->  Termin per Verwaltungslink verschieben */
export const POST = customerRoute("manage", async (req, { params }: { params: Promise<{ token: string }> }) => {
  const parsed = Body.safeParse(await readJson(req));
  if (!parsed.success) throw new CustomerError((tx) => tx.invalidTime);
  const { token } = await params;
  const booking = await db.booking.findUnique({ where: { manageToken: token }, select: { organizationId: true, hostId: true, coHostIds: true } });
  const by = (booking && (await editorOf(booking))) ?? undefined;
  const { start, host } = parsed.data;
  return bookedResult(await rescheduleBooking(token, start, { by, host }));
});
