type Links = { imprintUrl?: string | null; privacyUrl?: string | null };

/** Impressum und Datenschutz am Seitenende, sofern hinterlegt */
export function LegalLinks({ imprintUrl, privacyUrl, className = "" }: Links & { className?: string }) {
  if (!imprintUrl && !privacyUrl) return null;
  return (
    <footer className={`flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-muted ${className}`}>
      {imprintUrl && <a href={imprintUrl} target="_blank" rel="noreferrer" className="hover:underline">Impressum</a>}
      {privacyUrl && <a href={privacyUrl} target="_blank" rel="noreferrer" className="hover:underline">Datenschutz</a>}
    </footer>
  );
}

/** Angaben des Betreibers für Startseite und Anmeldung (IMPRINT_URL, PRIVACY_URL) */
export const operatorLinks = (): Links => ({ imprintUrl: process.env.IMPRINT_URL, privacyUrl: process.env.PRIVACY_URL });
