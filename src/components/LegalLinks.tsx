import { pageTexts } from "@/lib/texts/page";
import type { Voice } from "@/lib/texts/voice";

type Links = { imprintUrl?: string | null; privacyUrl?: string | null };

/** Impressum und Datenschutz am Seitenende, sofern hinterlegt. `children`: weitere Einträge */
export function LegalLinks({ imprintUrl, privacyUrl, voice = "SIE", className = "", children }: Links & { voice?: Voice; className?: string; children?: React.ReactNode }) {
  if (!imprintUrl && !privacyUrl && !children) return null;
  const tx = pageTexts(voice);
  return (
    <footer className={`flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-muted ${className}`}>
      {imprintUrl && <a href={imprintUrl} target="_blank" rel="noreferrer" className="hover:underline">{tx.imprint}</a>}
      {privacyUrl && <a href={privacyUrl} target="_blank" rel="noreferrer" className="hover:underline">{tx.privacy}</a>}
      {children}
    </footer>
  );
}

/** Angaben des Betreibers für Startseite und Anmeldung (IMPRINT_URL, PRIVACY_URL) */
export const operatorLinks = (): Links => ({ imprintUrl: process.env.IMPRINT_URL, privacyUrl: process.env.PRIVACY_URL });
