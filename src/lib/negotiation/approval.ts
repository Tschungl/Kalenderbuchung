import { intakeActive, intakeSummary, parseIntake, type IntakeAnswer, type Participant } from "./intake";
import { t } from "@/lib/salutation";
import { db } from "@/lib/db";
import { appUrl } from "@/lib/appUrl";
import { BookingError, createBooking } from "@/lib/booking";
import { enqueueAndRun } from "@/lib/jobs";
import { formatDateTime } from "@/lib/mail";
import { renderMail } from "@/lib/mailLayout";
import { loadEventTypeById } from "@/lib/slots";
import { parseRules } from "./rules";
import type { TranscriptEntry } from "./agent";
import type { Prisma } from "@prisma/client";

async function addSystemNote(negotiationId: string, transcript: unknown, text: string) {
  const entries = (transcript as TranscriptEntry[]) ?? [];
  entries.push({ role: "system", text, at: new Date().toISOString() });
  await db.negotiation.update({
    where: { id: negotiationId },
    data: { transcript: entries as unknown as Prisma.InputJsonValue },
  });
}

/** Ergebnis einer Freigabe. Die Seite zeigt dazu einen festen Text, nie Text aus der Adresszeile. */
export type ApprovalResult = "gebucht" | "abgelehnt" | "belegt" | "erledigt";

/** Gastgeber gibt eine Ausnahmezeit frei oder lehnt sie ab. */
export async function decideApproval(approvalToken: string, approve: boolean): Promise<ApprovalResult> {
  const neg = await db.negotiation.findUnique({ where: { approvalToken } });
  if (!neg || neg.status !== "AWAITING_APPROVAL" || !neg.pendingStart) {
    return "erledigt";
  }
  const et = await loadEventTypeById(neg.eventTypeId);
  if (!et) return "erledigt";
  // Nur eine Entscheidung zählt, auch wenn zwei Gastgeber gleichzeitig klicken
  const claimed = await db.negotiation.updateMany({
    where: { id: neg.id, status: "AWAITING_APPROVAL", approvalToken },
    data: { approvalToken: null },
  });
  if (!claimed.count) return "erledigt";
  const when = formatDateTime(neg.pendingStart, neg.timeZone);

  if (approve) {
    try {
      // Für die Freigabe gelten die erweiterten Regeln inkl. Wochenende
      const rules = { ...parseRules(et.negotiation), enabled: true };
      const booking = await createBooking(
        et,
        {
          start: neg.pendingStart,
          name: neg.customerName,
          email: neg.customerEmail,
          timeZone: neg.timeZone,
          guests: neg.participants as unknown as Participant[],
          notes: [
            `Per KI-Assistent vereinbart, vom Gastgeber freigegeben.${neg.pendingReason ? ` Begründung: ${neg.pendingReason}` : ""}`,
            intakeSummary(neg.intakeAnswers as unknown as IntakeAnswer[], neg.participants as unknown as Participant[], parseIntake(et.intake)),
          ]
            .filter(Boolean)
            .join("\n\n"),
        },
        {
          rules,
          maxGuests: Math.max(et.maxGuests, 3),
          intakeAnswers: intakeActive(parseIntake(et.intake)) ? (neg.intakeAnswers as unknown as IntakeAnswer[]) : undefined,
        },
      );
      await db.negotiation.update({
        where: { id: neg.id },
        data: { status: "BOOKED", bookingId: booking.id },
      });
      await addSystemNote(neg.id, neg.transcript, `Der Gastgeber hat ${when} freigegeben. Der Termin ist gebucht.`);
      return "gebucht";
    } catch (err) {
      if (!(err instanceof BookingError)) {
        // Technischer Fehler: der Link soll danach noch einmal funktionieren
        await db.negotiation.update({ where: { id: neg.id }, data: { approvalToken } });
        throw err;
      }
      // Zeit inzwischen belegt: der Kunde bekommt dieselbe Nachricht wie bei einer Ablehnung
    }
  }

  await db.negotiation.update({
    where: { id: neg.id },
    data: { status: "DECLINED", pendingStart: null },
  });
  await addSystemNote(neg.id, neg.transcript, `Die Zeit ${when} ist leider nicht möglich.`);
  const tx = t(et.organization.salutation);
  const mail = renderMail(
    {
      subject: `Termin am ${when} leider nicht möglich`,
      title: "Diese Zeit geht leider nicht",
      greeting: tx.hello(neg.customerName),
      paragraphs: [tx.declined(et.title, when)],
      action: { label: "Andere Zeit finden", href: `${appUrl()}/verhandlung/${neg.token}` },
    },
    et.organization,
  );
  await enqueueAndRun(et.organizationId, [{ kind: "mail", payload: { to: neg.customerEmail, ...mail } }]);
  return approve ? "belegt" : "abgelehnt";
}
