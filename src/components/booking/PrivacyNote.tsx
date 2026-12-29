import { useTexts } from "./VoiceProvider";

/** Hinweis auf die Datenschutzerklärung dort, wo Kunden Angaben machen. Ohne hinterlegten Link bleibt er weg. */
export function PrivacyNote({ url }: { url?: string | null }) {
  const tx = useTexts();
  if (!url) return null;
  return (
    <p className="text-xs text-muted">
      {tx.privacyNote}{" "}
      <a href={url} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-ink">{tx.privacyPolicy}</a>.
    </p>
  );
}
