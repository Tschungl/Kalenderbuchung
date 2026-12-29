"use client";

import { deleteEventType, duplicateEventType, toggleEventType } from "@/app/dashboard/actions";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { Icon } from "@/components/ui/Icon";
import { Menu } from "@/components/ui/Menu";

/** Seltenere Aktionen zu einem Meeting-Typ. `children` steht oben im Menü. */
export function EventTypeMenu({ id, title, active, children }: { id: string; title: string; active: boolean; children?: React.ReactNode }) {
  return (
    <Menu label={`Weitere Aktionen für ${title}`}>
      {children}
      <ActionForm action={toggleEventType.bind(null, id)} hideMessage>
        <SubmitButton className="menu-item" data-close>
          <Icon name={active ? "pause" : "play"} className="h-4.5 w-4.5" />
          {active ? "Pausieren" : "Wieder buchbar machen"}
        </SubmitButton>
      </ActionForm>
      <ActionForm action={duplicateEventType.bind(null, id)} hideMessage>
        <SubmitButton className="menu-item" data-close>
          <Icon name="copy" className="h-4.5 w-4.5" />
          Duplizieren
        </SubmitButton>
      </ActionForm>
      <ConfirmButton
        action={deleteEventType.bind(null, id)}
        label="Löschen"
        icon="trash"
        className="menu-item text-bad"
        title={`„${title}“ löschen?`}
        text="Die Buchungsseite und alle Links darauf funktionieren dann nicht mehr. Schon gebuchte Termine finden weiterhin statt und bleiben in Übersicht und Statistik. Soll nur vorübergehend niemand buchen, pausiere ihn stattdessen."
        confirmLabel="Endgültig löschen"
      />
    </Menu>
  );
}
