"use client";

import Link from "next/link";
import { markNoShow } from "@/app/dashboard/actions";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { Icon } from "@/components/ui/Icon";
import { Menu } from "@/components/ui/Menu";
import { CancelButton } from "./CancelButton";

type Props = {
  id: string;
  /** Beschreibt den Termin, z.B. „Beratung mit Kim am Montag, 10:00 Uhr“ */
  label: string;
  email?: string;
  meetingUrl?: string | null;
  /** Seite zum Verschieben; fehlt, wenn die Person den Termin nicht ändern darf */
  moveUrl?: string;
  /** Seite, um den Termin jemand anderem zu übergeben */
  handoverUrl?: string;
  /** Ist der Kunde als nicht erschienen vermerkt? Fehlt vor dem Termin und ohne Berechtigung. */
  missed?: boolean;
};

export function BookingMenu({ id, label, email, meetingUrl, moveUrl, handoverUrl, missed }: Props) {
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
          {handoverUrl && (
            <Link href={handoverUrl} className="menu-item">
              <Icon name="people" className="h-4.5 w-4.5" />
              Im Team übergeben
            </Link>
          )}
          <CancelButton id={id} label={label} icon="close" className="menu-item text-bad" />
        </>
      )}
      {missed !== undefined && (
        <ActionForm action={markNoShow} hideMessage>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="missed" value={missed ? "0" : "1"} />
          <SubmitButton className="menu-item" data-close>
            <Icon name={missed ? "check" : "hidden"} className="h-4.5 w-4.5" />
            {missed ? "War doch da" : "Nicht erschienen"}
          </SubmitButton>
        </ActionForm>
      )}
    </Menu>
  );
}
