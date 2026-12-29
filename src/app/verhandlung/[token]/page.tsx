import { notFound } from "next/navigation";
import { BrandedPage, OrgMark } from "@/components/BrandedPage";
import { NegotiationChat } from "@/components/NegotiationChat";
import { db } from "@/lib/db";
import type { TranscriptEntry } from "@/lib/negotiation/agent";

export default async function NegotiationPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const neg = await db.negotiation.findUnique({
    where: { token },
    include: { eventType: { include: { organization: true } } },
  });
  // Gelöschte Gespräche haben keinen Inhalt mehr
  if (!neg || neg.anonymizedAt) notFound();
  const booking = neg.bookingId ? await db.booking.findUnique({ where: { id: neg.bookingId }, select: { manageToken: true, status: true } }) : null;
  return (
    <BrandedPage org={neg.eventType.organization}>
      <div className="card mx-auto max-w-2xl space-y-4">
        <OrgMark name={neg.eventType.organization.name} logoUrl={neg.eventType.organization.logoUrl} />
        <h1 className="text-2xl font-semibold">{neg.eventType.title}</h1>
        <NegotiationChat
          mode="resume"
          token={neg.token}
          anrede={neg.eventType.organization.salutation}
          initialTranscript={neg.transcript as unknown as TranscriptEntry[]}
          initialStatus={neg.status}
          booking={booking ? { manageToken: booking.manageToken, pending: booking.status === "PENDING" } : undefined}
          privacyUrl={neg.eventType.organization.privacyUrl}
        />
      </div>
    </BrandedPage>
  );
}
