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
export type ApprovalResult = "gebucht" | "abgelehnt" | "belegt" | "vergeben" | "erledigt";

/** Zeiten, unter denen der Gastgeber wählen kann */
export const suggestedStarts = (neg: { pendingStart: Date | null; pendingStarts: Date[] }) =>
  neg.pendingStarts.length ? neg.pendingStarts : neg.pendingStart ? [neg.pendingStart] : [];

/**
 * Gastgeber gibt eine Zeit frei oder lehnt ab. `by` fehlt, wenn niemand angemeldet ist. `chosen` ist die Zeit, die er
 * sich unter mehreren ausgesucht hat. Ist sie inzwischen belegt, kann er noch eine der anderen nehmen („vergeben“).
 */
export async function decideApproval(approvalToken: string, approve: boolean, by?: Actor, chosen?: Date): Promise<ApprovalResult> {
  const neg = await db.negotiation.findUnique({ where: { approvalToken } });
  if (!neg || neg.status !== "AWAITING_APPROVAL" || !neg.pendingStart) {
    return "erledigt";
  }
  const starts = suggestedStarts(neg);
  const start = chosen ? starts.find((s) => s.getTime() === chosen.getTime()) : starts[0];
  if (!start) return "erledigt";
  const several = starts.length > 1;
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
  const label = (time: Date) => formatDateTime(time, neg.timeZone, tx.locale);

  if (approve) {
    try {
      // Für die Freigabe gelten die erweiterten Regeln inkl. Wochenende
      const rules = { ...parseRules(et.negotiation), enabled: true };
      const intake = parseIntake(et.intake);
      const participants = neg.participants as unknown as Participant[];
      const booking = await createBooking(
        et,
        {
          start,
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
      await addSystemNote(neg.id, neg.transcript, assistantTexts(voice).timeApproved(label(start)));
      await noteBooking(booking, by, several
        ? both(`hat die vorgeschlagene Zeit am ${at(start)} freigegeben`, `approved the suggested time on ${at(start)}`)
        : both(`hat die Ausnahmezeit am ${at(start)} freigegeben`, `approved the exceptional time on ${at(start)}`));
      return "gebucht";
    } catch (err) {
      if (!(err instanceof CustomerError)) {
        // Technischer Fehler: der Link soll danach noch einmal funktionieren
        await db.negotiation.update({ where: { id: neg.id }, data: { approvalToken } });
        throw err;
      }
      const others = starts.filter((s) => s !== start && s > new Date());
      if (others.length) {
        await db.negotiation.update({ where: { id: neg.id }, data: { approvalToken, pendingStart: others[0], pendingStarts: others } });
        return "vergeben";
      }
      // Zeit inzwischen belegt: der Kunde bekommt dieselbe Nachricht wie bei einer Ablehnung
    }
  }

  await db.negotiation.update({
    where: { id: neg.id },
    data: { status: "DECLINED", pendingStart: null, pendingStarts: [] },
  });
  await addSystemNote(neg.id, neg.transcript, several ? assistantTexts(voice).timesDeclined(starts.map(label).join("; ")) : assistantTexts(voice).timeDeclined(label(start)));
  const declined = several ? tx.timesDeclined : { ...tx.timeDeclined, subject: tx.timeDeclined.subject(label(start)) };
  const { title } = inLanguage(et, voice);
  const mail = renderMail(
    {
      lang: langOf(voice),
      subject: declined.subject,
      title: declined.title,
      greeting: tx.hello(neg.customerName),
      paragraphs: [several ? tx.requestedTimesDeclined(title, starts.map(label).join("; ")) : tx.requestedTimeDeclined(title, label(start))],
      action: { label: tx.timeDeclined.again, href: `${appUrl()}/verhandlung/${neg.token}` },
    },
    et.organization,
  );
  await enqueueAndRun(et.organizationId, [{ kind: "mail", payload: { to: neg.customerEmail, replyTo: et.hosts[0]?.user.email ?? undefined, ...mail } }]);
  if (!approve) {
    const days = starts.map(at).join(", ");
    await noteBooking({ organizationId: et.organizationId }, by, several
      ? both(`hat die vorgeschlagenen Zeiten am ${days} abgelehnt`, `declined the suggested times on ${days}`)
      : both(`hat die Ausnahmezeit am ${days} abgelehnt`, `declined the exceptional time on ${days}`));
  }
  return approve ? "belegt" : "abgelehnt";
}
