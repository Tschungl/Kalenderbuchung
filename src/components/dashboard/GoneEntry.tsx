"use client";

import { keepBooking, restoreBooking } from "@/app/dashboard/actions";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { CancelButton, type Scope } from "./CancelButton";

type Props = { id: string; /** Beschreibt den Termin */ label: string; /** Wer noch mit ihm rechnet, z.B. „Kim“ oder „Die Teilnehmer“ */ who: string; scope?: Scope };

/** Was mit einem Termin werden soll, den jemand im Kalender gelöscht hat */
export function GoneEntry({ id, label, who, scope }: Props) {
  const booking = <input type="hidden" name="id" value={id} />;
  return (
    <div className="space-y-3">
      <p className="text-sm text-soft">{who} {scope === "group" ? "rechnen" : "rechnet"} weiter mit diesem Termin. Fällt er aus? Bis zu deiner Antwort gehen keine Erinnerungen raus.</p>
      <div className="flex flex-wrap items-start gap-2">
        <CancelButton id={id} label={label} scope={scope} text="Termin absagen" />
        <ActionForm action={restoreBooking} className="flex max-w-full flex-wrap gap-2">
          {booking}
          <SubmitButton className="btn-secondary" busy="Wird eingetragen…">Wieder eintragen</SubmitButton>
        </ActionForm>
        <ActionForm action={keepBooking} className="flex max-w-full flex-wrap gap-2">
          {booking}
          <SubmitButton className="btn-secondary" busy="Einen Moment…">Findet trotzdem statt</SubmitButton>
        </ActionForm>
      </div>
    </div>
  );
}
