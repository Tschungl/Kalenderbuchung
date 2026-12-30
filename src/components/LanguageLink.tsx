import type { T } from "@/lib/texts/team";

/** Führt zur selben Seite in der anderen Sprache. Für Seiten vor der Anmeldung, danach gilt die Wahl unter „Mein Konto“. */
export function LanguageLink({ t, path, className = "hover:underline" }: { t: T; path: string; className?: string }) {
  const [lang, label] = t.language === "EN" ? ["de", "Deutsch"] : ["en", "English"];
  return <a href={`${path}?lang=${lang}`} lang={lang} hrefLang={lang} className={className}>{label}</a>;
}
