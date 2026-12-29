import type { NextRequest } from "next/server";
import { bookingTable } from "@/lib/bookingExport";
import { bookingsWhere, readBookingFilter } from "@/lib/bookingFilter";
import { take } from "@/lib/security/rateLimit";
import { requireManagerPage } from "@/lib/session";
import { dayInZone } from "@/lib/zone";

/** Buchungen als Tabelle herunterladen, mit denselben Filtern wie die Liste. Nur für Inhaber und Admins. */
export async function GET(req: NextRequest) {
  const { org, user } = await requireManagerPage();
  const allowed = take("export", user.id);
  if (!allowed.ok) {
    return new Response("Das waren viele Downloads kurz hintereinander. Bitte warte ein paar Minuten.", {
      status: 429,
      headers: { "Retry-After": String(allowed.retryAfter), "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const filter = readBookingFilter(Object.fromEntries(req.nextUrl.searchParams));
  const rows = bookingTable(bookingsWhere(org.id, filter), { past: filter.past, timeZone: user.timeZone });
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { value, done } = await rows.next();
      if (done) controller.close();
      else controller.enqueue(encoder.encode(value));
    },
    async cancel() {
      await rows.return();
    },
  });
  const name = `buchungen-${filter.past ? "vergangen" : "kommend"}-${dayInZone(Date.now(), user.timeZone)}.csv`;
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
