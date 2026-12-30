import { notFound } from "next/navigation";
import { note } from "@/lib/activity";
import { customerReport } from "@/lib/customerReport";
import { findCustomer } from "@/lib/customers";
import { downloadBlocked, fileResponse } from "@/lib/download";
import { accessOf, requireManagerPage } from "@/lib/session";
import { dayInZone } from "@/lib/zone";

/** Auskunft über alle gespeicherten Daten einer Person als Textdatei. Nur für Inhaber und Admins. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireManagerPage();
  const blocked = downloadBlocked(ctx.user.id);
  if (blocked) return blocked;
  const customer = await findCustomer(accessOf(ctx), (await params).id);
  if (!customer) notFound();
  const { timeZone } = ctx.user;
  // Die Kennung am Anfang zeigt älteren Windows-Programmen, dass Umlaute als UTF-8 folgen
  const report = `\uFEFF${await customerReport(ctx.org, customer, timeZone)}`;
  await note(ctx.org.id, ctx.user, { area: "kunden", text: "hat die Auskunft über einen Kunden heruntergeladen" });
  return fileResponse(report, { name: `auskunft-${dayInZone(Date.now(), timeZone)}.txt`, type: "text/plain" });
}
