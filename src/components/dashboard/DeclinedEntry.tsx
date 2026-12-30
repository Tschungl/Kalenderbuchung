"use client";

import { keepDeclinedBooking } from "@/app/dashboard/actions";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { CancelButton } from "./CancelButton";

type Props = { id: string; /** Beschreibt den Termin */ label: string; /** Name des Kunden */ who: string };

/** Was mit einem Termin werden soll, den der Kunde in seinem eigenen Kalender abgesagt hat */
export function DeclinedEntry({ id, label, who }: Props) {
  return (
    <div className="space-y-3">
      <p className="text-sm text-soft">{who} hat im eigenen Kalender abgesagt. Fällt der Termin aus? Bis zu deiner Antwort bleibt die Zeit belegt, und es gehen keine Erinnerungen raus.</p>
      <div className="flex flex-wrap items-start gap-2">
        <CancelButton id={id} label={label} text="Termin absagen" />
        <ActionForm action={keepDeclinedBooking} className="flex max-w-full flex-wrap gap-2">
          <input type="hidden" name="id" value={id} />
          <SubmitButton className="btn-secondary" busy="Einen Moment…">Findet trotzdem statt</SubmitButton>
        </ActionForm>
      </div>
    </div>
  );
}
