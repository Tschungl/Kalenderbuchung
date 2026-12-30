"use client";

import { SearchField } from "@/components/ui/SearchField";
import { Select } from "@/components/ui/Select";

type Props = {
  /** Was sonst in der Adresse steht und beim Filtern so bleibt */
  keep: Record<string, string>;
  host: string;
  hosts: { id: string; name: string }[];
  everyone?: string;
  /** Fehlt, wo es nichts zu suchen gibt */
  query?: string;
};

/** Filtert beim Auswählen sofort, die Suche läuft mit der Eingabetaste oder dem Lupen-Knopf */
export function BookingFilter({ keep, host, hosts, everyone = "Alle Gastgeber", query }: Props) {
  return (
    <form className="flex min-w-0 flex-1 basis-72 gap-2 sm:justify-end" action="/dashboard/bookings">
      {Object.entries(keep).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      {hosts.length > 0 && (
        <Select name="host" defaultValue={host} aria-label="Gastgeber" className="w-40 shrink-0" onChange={(e) => e.currentTarget.form?.requestSubmit()}>
          <option value="">{everyone}</option>
          {hosts.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
        </Select>
      )}
      {query !== undefined && <SearchField defaultValue={query} className="flex-1 sm:max-w-56" />}
    </form>
  );
}
