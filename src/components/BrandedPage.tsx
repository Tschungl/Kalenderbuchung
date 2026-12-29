import { LegalLinks } from "@/components/LegalLinks";
import { VoiceProvider } from "@/components/booking/VoiceProvider";
import { brandingStyle, type Branding } from "@/lib/branding";
import { langOf, type Voice } from "@/lib/texts/voice";

type Org = Branding & { name: string; imprintUrl: string | null; privacyUrl: string | null };

/** Rahmen für alle öffentlichen Buchungsseiten: Farben, Schrift, Hintergrund, Sprache und Pflichtangaben. */
export function BrandedPage({
  org,
  voice,
  canSwitch,
  compact,
  children,
}: {
  org: Org;
  voice: Voice;
  /** Bietet am Ende der Seite die andere Sprache an */
  canSwitch?: boolean;
  /** Eingebettet in eine fremde Webseite */
  compact?: boolean;
  children: React.ReactNode;
}) {
  const { className, style } = brandingStyle(org);
  return (
    <div lang={langOf(voice)} className={`branded flex flex-col ${className}`} style={compact ? { ...style, minHeight: 0 } : style}>
      <main className={compact ? "px-3 py-3" : "mx-auto w-full max-w-5xl grow px-3 py-4 sm:px-6 sm:py-12"}>
        <VoiceProvider voice={voice}>{children}</VoiceProvider>
      </main>
      {!compact && (
        <LegalLinks {...org} voice={voice} className="px-6 pb-8">
          {canSwitch && (voice === "EN" ? <a href="?lang=de" lang="de" className="hover:underline">Deutsch</a> : <a href="?lang=en" lang="en" className="hover:underline">English</a>)}
        </LegalLinks>
      )}
    </div>
  );
}

/** Logo und Name der Organisation; ohne Logo steht dort der Anfangsbuchstabe. */
export function OrgMark({ name, logoUrl, inverted }: { name: string; logoUrl: string | null; inverted?: boolean }) {
  return (
    <span className="flex items-center gap-3">
      {logoUrl ? (
        <img src={logoUrl} alt="" width={36} height={36} className="h-9 w-9 rounded-full bg-white object-cover" />
      ) : (
        <span
          aria-hidden="true"
          className="grid h-9 w-9 place-items-center rounded-full text-sm font-bold"
          style={inverted ? { backgroundColor: "var(--on-brand)", color: "var(--brand)" } : { backgroundColor: "var(--brand)", color: "var(--on-brand)" }}
        >
          {name.trim().charAt(0).toUpperCase()}
        </span>
      )}
      <span className="font-semibold">{name}</span>
    </span>
  );
}
