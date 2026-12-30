import type { Prisma } from "@prisma/client";
import { at, noteBooking } from "@/lib/activity";
import { appUrl } from "@/lib/appUrl";
import { createBooking } from "@/lib/booking";
import type { Actor } from "@/lib/bookingMails";
import { db } from "@/lib/db";
import { intakeActive, parseIntake, storedAnswers, type IntakeAnswer, type Participant } from "@/lib/intake";
import { enqueueAndRun } from "@/lib/jobs";
import { formatDateTime } from "@/lib/mail";
import { renderMail } from "@/lib/mailLayout";
import { loadEventTypeById } from "@/lib/slots";
import { assistantTexts } from "@/lib/texts/assistant";
import { CustomerError } from "@/lib/texts/errors";
import { mailTexts } from "@/lib/texts/mail";
import { both } from "@/lib/texts/team";
import { langOf, voiceOf } from "@/lib/texts/voice";
import { inLanguage } from "@/lib/translation";
import { wishFor } from "@/lib/wish";
import type { TranscriptEntry } from "./agent";
import { parseRules } from "./rules";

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

/** Gastgeber gibt eine Ausnahmezeit frei oder lehnt sie ab. `by` fehlt, wenn niemand angemeldet ist. */
export async function decideApproval(approvalToken: string, approve: boolean, by?: Actor): Promise<ApprovalResult> {
  const neg = await db.negotiation.findUnique({ where: { approvalToken } });
  if (!neg || neg.status !== "AWAITING_APPROVAL" || !neg.pendingStart) {
    return "erledigt";
  }
  const found = await loadEventTypeById(neg.eventTypeId);
  if (!found) return "erledigt";
  // Zugestimmt wird der angefragten Länge, auch wenn sie sonst niemand mehr wählen kann
  const et = { ...found, durationMin: neg.durationMin ?? found.durationMin };
  // Nur eine Entscheidung zählt, auch wenn zwei Gastgeber gleichzeitig klicken
  const claimed = await db.negotiation.updateMany({
    where: { id: neg.id, status: "AWAITING_APPROVAL", approvalToken },
    data: { approvalToken: null },
  });
  if (!claimed.count) return "erledigt";
  const voice = voiceOf(neg.language, et.organization.salutation);
  const tx = mailTexts(voice);
  const when = formatDateTime(neg.pendingStart, neg.timeZone, tx.locale);

  if (approve) {
    try {
      // Für die Freigabe gelten die erweiterten Regeln inkl. Wochenende
      const rules = { ...parseRules(et.negotiation), enabled: true };
      const intake = parseIntake(et.intake);
      const participants = neg.participants as unknown as Participant[];
      const booking = await createBooking(
        et,
        {
          start: neg.pendingStart,
          name: neg.customerName,
          email: neg.customerEmail,
          company: neg.customerCompany,
          timeZone: neg.timeZone,
          language: neg.language,
          followUpAllowed: neg.followUpAllowed,
          guests: participants,
          notes: `Per KI-Assistent vereinbart, vom Gastgeber freigegeben.${neg.pendingReason ? ` Begründung: ${neg.pendingReason}` : ""}`,
        },
        {
          ...wishFor(et, neg.wishedHostId),
          rules,
          approved: true,
          maxGuests: Math.max(et.maxGuests, 3),
          answers: intakeActive(intake) ? storedAnswers(intake, neg.intakeAnswers as unknown as IntakeAnswer[], participants) : undefined,
        },
      );
      await db.negotiation.update({
        where: { id: neg.id },
        data: { status: "BOOKED", bookingId: booking.id },
      });
      await addSystemNote(neg.id, neg.transcript, assistantTexts(voice).timeApproved(when));
      await noteBooking(booking, by, both(`hat die Ausnahmezeit am ${at(neg.pendingStart)} freigegeben`, `approved the exceptional time on ${at(neg.pendingStart)}`));
      return "gebucht";
    } catch (err) {
      if (!(err instanceof CustomerError)) {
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
  await addSystemNote(neg.id, neg.transcript, assistantTexts(voice).timeDeclined(when));
  const mail = renderMail(
    {
      lang: langOf(voice),
      subject: tx.timeDeclined.subject(when),
      title: tx.timeDeclined.title,
      greeting: tx.hello(neg.customerName),
      paragraphs: [tx.requestedTimeDeclined(inLanguage(et, voice).title, when)],
      action: { label: tx.timeDeclined.again, href: `${appUrl()}/verhandlung/${neg.token}` },
    },
    et.organization,
  );
  await enqueueAndRun(et.organizationId, [{ kind: "mail", payload: { to: neg.customerEmail, replyTo: et.hosts[0]?.user.email ?? undefined, ...mail } }]);
  if (!approve) await noteBooking({ organizationId: et.organizationId }, by, both(`hat die Ausnahmezeit am ${at(neg.pendingStart)} abgelehnt`, `declined the exceptional time on ${at(neg.pendingStart)}`));
  return approve ? "belegt" : "abgelehnt";
}
