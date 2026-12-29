"use client";

import { cancelBookingFromDashboard } from "@/app/dashboard/actions";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { Icon } from "@/components/ui/Icon";
import { Menu } from "@/components/ui/Menu";

type Props = {
  id: string;
  /** Beschreibt den Termin, z.B. „Beratung mit Kim am Montag, 10:00 Uhr“ */
  label: string;
  email?: string;
  meetingUrl?: string | null;
  /** Seite zum Verschieben; fehlt, wenn die Person den Termin nicht ändern darf */
  moveUrl?: string;
};

export function BookingMenu({ id, label, email, meetingUrl, moveUrl }: Props) {
  return (
    <Menu label={`Weitere Aktionen: ${label}`}>
      {meetingUrl && (
        <a href={meetingUrl} target="_blank" rel="noreferrer" className="menu-item">
          <Icon name="video" className="h-4.5 w-4.5" />
          Videokonferenz öffnen
        </a>
      )}
      {email && (
        <a href={`mailto:${email}`} className="menu-item">
          <Icon name="mail" className="h-4.5 w-4.5" />
          E-Mail schreiben
        </a>
      )}
      {moveUrl && (
        <>
          <a href={moveUrl} target="_blank" className="menu-item">
            <Icon name="repeat" className="h-4.5 w-4.5" />
            Verschieben
          </a>
          <ConfirmButton
            action={cancelBookingFromDashboard}
            label="Absagen"
            icon="close"
            className="menu-item text-bad"
            title="Termin absagen?"
            text={`${label}. Der Termin wird aus den Kalendern gelöscht und alle Beteiligten bekommen eine E-Mail.`}
            confirmLabel="Termin absagen"
          >
            <input type="hidden" name="id" value={id} />
            <label className="label mt-4" htmlFor={`grund-${id}`}>
              Grund <span className="font-normal text-muted">(optional, steht in der E-Mail)</span>
            </label>
            <textarea className="input" id={`grund-${id}`} name="reason" rows={2} maxLength={500} />
          </ConfirmButton>
        </>
      )}
    </Menu>
  );
}
