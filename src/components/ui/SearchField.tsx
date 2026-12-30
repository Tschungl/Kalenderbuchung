import { getT } from "@/lib/teamLanguage";
import { Icon } from "./Icon";

/** Suchfeld für Kunden. Gesucht wird mit der Eingabetaste oder dem Lupen-Knopf. */
export async function SearchField({ defaultValue, className = "" }: { defaultValue: string; className?: string }) {
  const t = await getT();
  return (
    <span className={`relative block min-w-0 ${className}`}>
      <input type="search" name="suche" defaultValue={defaultValue} placeholder={t("Name, Firma, E-Mail, Telefon", "Name, company, email, phone")} aria-label={t("Kunden suchen", "Search customers")} className="input pr-10" />
      <button className="absolute inset-y-0 right-0 grid w-10 place-items-center text-muted hover:text-ink" aria-label={t("Suchen", "Search")}>
        <Icon name="search" className="h-4 w-4" />
      </button>
    </span>
  );
}
