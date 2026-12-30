import { notFound } from "next/navigation";
import { cache } from "react";
import { BrandedPage } from "@/components/BrandedPage";
import { OrgMark } from "@/components/OrgMark";
import { NegotiationChat } from "@/components/NegotiationChat";
import { db } from "@/lib/db";
import type { TranscriptEntry } from "@/lib/negotiation/agent";
import { assistantAsksFirst, parseRules } from "@/lib/negotiation/rules";
import { privateMetadata } from "@/lib/orgPage";
import { pageTexts } from "@/lib/texts/page";
import { voiceOf } from "@/lib/texts/voice";
import { inLanguage } from "@/lib/translation";

type Props = { params: Promise<{ token: string }> };

const loadNegotiation = cache(async (token: string) => {
  const neg = await db.negotiation.findUnique({
    where: { token },
    include: { eventType: { include: { organization: true } } },
  });
  // Gelöschte Gespräche haben keinen Inhalt mehr
  if (!neg || neg.anonymizedAt) notFound();
  return { ...neg, voice: voiceOf(neg.language, neg.eventType.organization.salutation) };
});

export async function generateMetadata({ params }: Props) {
  const neg = await loadNegotiation((await params).token);
  return privateMetadata(pageTexts(neg.voice).chatTitle, neg.eventType.organization);
}

export default async function NegotiationPage({ params }: Props) {
  const neg = await loadNegotiation((await params).token);
  const { organization: org, title, negotiation } = inLanguage(neg.eventType, neg.voice);
  const booking = neg.bookingId ? await db.booking.findUnique({ where: { id: neg.bookingId }, select: { manageToken: true, status: true } }) : null;
  return (
    <BrandedPage org={org} voice={neg.voice}>
      <div className="card mx-auto max-w-2xl space-y-4">
        <OrgMark name={org.name} logoUrl={org.logoUrl} />
        <h1 className="text-2xl font-semibold">{title}</h1>
        <NegotiationChat
          mode="resume"
          asRequest={assistantAsksFirst(neg.eventType, parseRules(negotiation))}
          token={neg.token}
          initialTranscript={neg.transcript as unknown as TranscriptEntry[]}
          initialStatus={neg.status}
          booking={booking ? { manageToken: booking.manageToken, pending: booking.status === "PENDING" } : undefined}
          privacyUrl={org.privacyUrl}
        />
      </div>
    </BrandedPage>
  );
}
