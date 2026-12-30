import { notFound } from "next/navigation";
import { note } from "@/lib/activity";
import { customerReport } from "@/lib/customerReport";
import { findCustomer } from "@/lib/customers";
import { downloadBlocked, fileResponse } from "@/lib/download";
import { accessOf, requireManagerPage } from "@/lib/session";
import { getT } from "@/lib/teamLanguage";
import { both } from "@/lib/texts/team";
import { dayInZone } from "@/lib/zone";

/** Auskunft über alle gespeicherten Daten einer Person als Textdatei. Nur für Inhaber und Admins. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  const ctx = await requireManagerPage();
  const blocked = downloadBlocked(ctx.user.id, t);
  if (blocked) return blocked;
  const customer = await findCustomer(accessOf(ctx), (await params).id);
  if (!customer) notFound();
  const { timeZone } = ctx.user;
  // Die Kennung am Anfang zeigt älteren Windows-Programmen, dass Umlaute als UTF-8 folgen
  const report = `\uFEFF${await customerReport(ctx.org, customer, timeZone, t)}`;
  await note(ctx.org.id, ctx.user, { area: "kunden", text: both("hat die Auskunft über einen Kunden heruntergeladen", "downloaded the data report of a customer") });
  return fileResponse(report, { name: `${t("auskunft", "data-report")}-${dayInZone(Date.now(), timeZone)}.txt`, type: "text/plain" });
}
