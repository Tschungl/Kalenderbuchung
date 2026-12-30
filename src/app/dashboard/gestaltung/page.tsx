import { BrandingEditor } from "@/components/BrandingEditor";
import { db } from "@/lib/db";
import { canManage, requireMember } from "@/lib/session";
import { getT, pageTitle } from "@/lib/teamLanguage";
import { updateBranding } from "./actions";

export const generateMetadata = pageTitle("Gestaltung", "Design");

export default async function BrandingPage() {
  const t = await getT();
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
        <h1 className="page-title">{t("Gestaltung", "Design")}</h1>
        <p className="mt-2 max-w-prose text-soft">{t("So sehen Kunden deine Buchungsseite und deine E-Mails.", "This is how customers see your booking page and your emails.")}</p>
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
