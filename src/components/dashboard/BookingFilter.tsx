"use client";

import { SearchField } from "@/components/ui/SearchField";
import { Select } from "@/components/ui/Select";
import type { View } from "@/lib/bookingFilter";

/** Filtert beim Auswählen sofort, die Suche läuft mit der Eingabetaste oder dem Lupen-Knopf */
export function BookingFilter({ view, host, hosts, query }: { view: View; host: string; hosts: { id: string; name: string }[]; query: string }) {
  return (
    <form className="flex min-w-0 flex-1 basis-72 gap-2 sm:justify-end" action="/dashboard/bookings">
      <input type="hidden" name="zeit" value={view} />
      {hosts.length > 0 && (
        <Select name="host" defaultValue={host} aria-label="Gastgeber" className="w-40 shrink-0" onChange={(e) => e.currentTarget.form?.requestSubmit()}>
          <option value="">Alle Gastgeber</option>
          {hosts.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
        </Select>
      )}
      <SearchField defaultValue={query} className="flex-1 sm:max-w-56" />
    </form>
  );
}
