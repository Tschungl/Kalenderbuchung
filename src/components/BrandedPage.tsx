import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { LegalLinks } from "@/components/LegalLinks";
import { VoiceProvider } from "@/components/booking/VoiceProvider";
import { OWN_DOMAIN, appUrl, ownDomainOf } from "@/lib/appUrl";
import { brandingStyle, type Branding } from "@/lib/branding";
import { langOf, type Voice } from "@/lib/texts/voice";

type Org = Branding & { name: string; imprintUrl: string | null; privacyUrl: string | null; customDomain: string | null; domainVerifiedAt: Date | null };

/**
 * Unter einer eigenen Domain ist nur die Organisation zu sehen, der sie gehört. Sonst ließe sich mit einem Link wie
 * termine.firma.de/booking/… eine fremde Buchungsseite zeigen, die nach dieser Firma aussieht. Alles andere geht zur App.
 */
async function onlyAtHome(org: Org) {
  const asked = (await headers()).get(OWN_DOMAIN);
  if (!asked) return;
  const { hostname, pathname, search } = new URL(asked);
  if (hostname !== ownDomainOf(org)) redirect(`${appUrl()}${pathname}${search}`);
}

/** Rahmen für alle öffentlichen Buchungsseiten: Farben, Schrift, Hintergrund, Sprache und Pflichtangaben. */
export async function BrandedPage({
  org,
  voice,
  otherLanguage,
  compact,
  children,
}: {
  org: Org;
  voice: Voice;
  /** Adresse der Seite in der anderen Sprache, steht am Ende */
  otherLanguage?: string;
  /** Eingebettet in eine fremde Webseite */
  compact?: boolean;
  children: React.ReactNode;
}) {
  await onlyAtHome(org);
  const { className, style } = brandingStyle(org);
  return (
    <div lang={langOf(voice)} className={`branded flex flex-col ${className}`} style={compact ? { ...style, minHeight: 0 } : style}>
      <main className={compact ? "px-3 py-3" : "mx-auto w-full max-w-5xl grow px-3 py-4 sm:px-6 sm:py-12"}>
        <VoiceProvider voice={voice}>{children}</VoiceProvider>
      </main>
      {!compact && (
        <LegalLinks {...org} voice={voice} className="px-6 pb-8">
          {otherLanguage && <a href={otherLanguage} lang={voice === "EN" ? "de" : "en"} className="hover:underline">{voice === "EN" ? "Deutsch" : "English"}</a>}
        </LegalLinks>
      )}
    </div>
  );
}
