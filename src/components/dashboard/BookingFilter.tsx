import { AutoSelect } from "@/components/ui/AutoSelect";
import { SearchField } from "@/components/ui/SearchField";
import { getT } from "@/lib/teamLanguage";
import { type Both, both } from "@/lib/texts/team";

type Props = {
  /** Was sonst in der Adresse steht und beim Filtern so bleibt */
  keep: Record<string, string>;
  host: string;
  hosts: { id: string; name: string }[];
  everyone?: Both;
  /** Fehlt, wo es nichts zu suchen gibt */
  query?: string;
};

/** Filtert beim Auswählen sofort, die Suche läuft mit der Eingabetaste oder dem Lupen-Knopf */
export async function BookingFilter({ keep, host, hosts, everyone = both("Alle Gastgeber", "All hosts"), query }: Props) {
  const t = await getT();
  return (
    <form className="flex min-w-0 flex-1 basis-72 gap-2 sm:justify-end" action="/dashboard/bookings">
      {Object.entries(keep).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      {hosts.length > 0 && (
        <AutoSelect name="host" defaultValue={host} aria-label={t("Gastgeber", "Host")} className="w-40 shrink-0">
          <option value="">{t(everyone)}</option>
          {hosts.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
        </AutoSelect>
      )}
      {query !== undefined && <SearchField defaultValue={query} className="flex-1 sm:max-w-56" />}
    </form>
  );
}
