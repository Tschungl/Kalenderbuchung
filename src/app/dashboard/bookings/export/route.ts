import type { NextRequest } from "next/server";
import { note } from "@/lib/activity";
import { bookingTable } from "@/lib/bookingExport";
import { bookingsWhere, readBookingFilter } from "@/lib/bookingFilter";
import { downloadBlocked, fileResponse } from "@/lib/download";
import { requireManagerPage } from "@/lib/session";
import { dayInZone } from "@/lib/zone";

/** Buchungen als Tabelle herunterladen, mit denselben Filtern wie die Liste. Nur für Inhaber und Admins. */
export async function GET(req: NextRequest) {
  const { org, user } = await requireManagerPage();
  const blocked = downloadBlocked(user.id);
  if (blocked) return blocked;

  const filter = readBookingFilter(Object.fromEntries(req.nextUrl.searchParams));
  const rows = bookingTable(bookingsWhere({ organizationId: org.id }, filter), { newestFirst: filter.view === "vergangen", timeZone: user.timeZone });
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
  await note(org.id, user, { area: "kunden", text: "hat Buchungen als Tabelle heruntergeladen" });
  const name = `buchungen-${filter.view}-${dayInZone(Date.now(), user.timeZone)}.csv`;
  return fileResponse(body, { name, type: "text/csv" });
}
