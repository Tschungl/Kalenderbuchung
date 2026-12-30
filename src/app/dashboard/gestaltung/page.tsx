import { BrandingEditor } from "@/components/BrandingEditor";
import { db } from "@/lib/db";
import { canManage, requireMember } from "@/lib/session";
import { updateBranding } from "./actions";

export const metadata = { title: "Gestaltung" };

export default async function BrandingPage() {
  const { org, membership } = await requireMember();
  const events = await db.eventType.findMany({
    where: { organizationId: org.id, active: true },
    orderBy: { createdAt: "asc" },
    take: 3,
    select: { title: true, durationMin: true, moreDurations: true },
  });
  const { brandColor, logoUrl, welcomeTitle, welcomeText, confirmationText, fontStyle, buttonStyle, pageTheme, language, salutation } = org;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">Gestaltung</h1>
        <p className="mt-2 max-w-prose text-soft">So sehen Kunden deine Buchungsseite und deine E-Mails.</p>
      </div>
      <BrandingEditor
        initial={{ brandColor, logoUrl, welcomeTitle, welcomeText, confirmationText, fontStyle, buttonStyle, pageTheme, language, salutation }}
        orgName={org.name}
        sampleEvents={events}
        disabled={!canManage(membership.role)}
        action={updateBranding}
      />
    </div>
  );
}
