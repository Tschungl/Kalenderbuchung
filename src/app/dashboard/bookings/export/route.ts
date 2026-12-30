import type { NextRequest } from "next/server";
import { note } from "@/lib/activity";
import { bookingTable } from "@/lib/bookingExport";
import { bookingsWhere, readBookingFilter, type View } from "@/lib/bookingFilter";
import { downloadBlocked, fileResponse } from "@/lib/download";
import { requireManagerPage } from "@/lib/session";
import { getT } from "@/lib/teamLanguage";
import { both, type Both } from "@/lib/texts/team";
import { dayInZone } from "@/lib/zone";

const FILE_NAME: Record<View, Both> = { kommend: both("kommend", "upcoming"), vergangen: both("vergangen", "past"), anfragen: both("anfragen", "requests") };

/** Buchungen als Tabelle herunterladen, mit denselben Filtern wie die Liste. Nur für Inhaber und Admins. */
export async function GET(req: NextRequest) {
  const t = await getT();
  const { org, user } = await requireManagerPage();
  const blocked = downloadBlocked(user.id, t);
  if (blocked) return blocked;

  const filter = readBookingFilter(Object.fromEntries(req.nextUrl.searchParams));
  const rows = bookingTable(bookingsWhere({ organizationId: org.id }, filter), { newestFirst: filter.view === "vergangen", timeZone: user.timeZone }, t);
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
  await note(org.id, user, { area: "kunden", text: both("hat Buchungen als Tabelle heruntergeladen", "downloaded bookings as a table") });
  const name = `${t("buchungen", "bookings")}-${t(FILE_NAME[filter.view])}-${dayInZone(Date.now(), user.timeZone)}.csv`;
  return fileResponse(body, { name, type: "text/csv" });
}
