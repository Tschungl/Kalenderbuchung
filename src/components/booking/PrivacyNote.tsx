import { t, type Anrede } from "@/lib/salutation";

/** Hinweis auf die Datenschutzerklärung dort, wo Kunden Angaben machen. Ohne hinterlegten Link bleibt er weg. */
export function PrivacyNote({ url, anrede }: { url?: string | null; anrede?: Anrede }) {
  if (!url) return null;
  return (
    <p className="text-xs text-muted">
      {t(anrede).privacy}{" "}
      <a href={url} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-ink">Datenschutzerklärung</a>.
    </p>
  );
}
