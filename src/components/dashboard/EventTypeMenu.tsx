"use client";

import { deleteEventType, duplicateEventType, toggleEventType } from "@/app/dashboard/actions";
import { useT } from "@/components/TeamLanguage";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { Icon } from "@/components/ui/Icon";
import { Menu } from "@/components/ui/Menu";

/** Seltenere Aktionen zu einem Meeting-Typ. `children` steht oben im Menü. */
export function EventTypeMenu({ id, title, active, children }: { id: string; title: string; active: boolean; children?: React.ReactNode }) {
  const t = useT();
  return (
    <Menu label={t(`Weitere Aktionen für ${title}`, `More actions for ${title}`)}>
      {children}
      <ActionForm action={toggleEventType.bind(null, id)} hideMessage>
        <SubmitButton className="menu-item" data-close>
          <Icon name={active ? "pause" : "play"} className="h-4.5 w-4.5" />
          {active ? t("Pausieren", "Pause") : t("Wieder buchbar machen", "Make bookable again")}
        </SubmitButton>
      </ActionForm>
      <ActionForm action={duplicateEventType.bind(null, id)} hideMessage>
        <SubmitButton className="menu-item" data-close>
          <Icon name="copy" className="h-4.5 w-4.5" />
          {t("Duplizieren", "Duplicate")}
        </SubmitButton>
      </ActionForm>
      <ConfirmButton
        action={deleteEventType.bind(null, id)}
        label={t("Löschen", "Delete")}
        icon="trash"
        className="menu-item text-bad"
        title={t(`„${title}“ löschen?`, `Delete “${title}”?`)}
        text={t("Die Buchungsseite und alle Links darauf funktionieren dann nicht mehr. Schon gebuchte Termine finden weiterhin statt und bleiben in Übersicht und Statistik. Soll nur vorübergehend niemand buchen, pausiere ihn stattdessen.", "The booking page and all links to it will stop working. Appointments already booked will still take place and remain in the overview and statistics. If you only want to stop bookings temporarily, pause it instead.")}
        confirmLabel={t("Endgültig löschen", "Delete permanently")}
      />
    </Menu>
  );
}
