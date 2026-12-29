"use client";

import { Icon } from "@/components/ui/Icon";
import { Select } from "@/components/ui/Select";

/** Filtert beim Auswählen sofort, die Suche läuft mit der Eingabetaste oder dem Lupen-Knopf */
export function BookingFilter({ past, host, hosts, query }: { past: boolean; host: string; hosts: { id: string; name: string }[]; query: string }) {
  return (
    <form className="flex min-w-0 flex-1 basis-72 gap-2 sm:justify-end" action="/dashboard/bookings">
      <input type="hidden" name="zeit" value={past ? "vergangen" : "kommend"} />
      {hosts.length > 0 && (
        <Select name="host" defaultValue={host} aria-label="Gastgeber" className="w-40 shrink-0" onChange={(e) => e.currentTarget.form?.requestSubmit()}>
          <option value="">Alle Gastgeber</option>
          {hosts.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
        </Select>
      )}
      <span className="relative min-w-0 flex-1 sm:max-w-56">
        <input type="search" name="suche" defaultValue={query} placeholder="Name, E-Mail" aria-label="Kunden suchen" className="input pr-10" />
        <button className="absolute inset-y-0 right-0 grid w-10 place-items-center text-muted hover:text-ink" aria-label="Suchen">
          <Icon name="search" className="h-4 w-4" />
        </button>
      </span>
    </form>
  );
}
