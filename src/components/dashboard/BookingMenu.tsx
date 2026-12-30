"use client";

import Link from "next/link";
import { markNoShow } from "@/app/dashboard/actions";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { CopyButton } from "@/components/ui/CopyButton";
import { Icon } from "@/components/ui/Icon";
import { Menu } from "@/components/ui/Menu";
import { phoneLink } from "@/lib/phone";
import { CancelButton, type Scope } from "./CancelButton";

type Props = {
  id: string;
  /** Beschreibt den Termin, z.B. „Beratung mit Kim am Montag, 10:00 Uhr“ */
  label: string;
  scope?: Scope;
  inSeries?: boolean;
  email?: string | null;
  phone?: string | null;
  meetingUrl?: string | null;
  /** Seite zum Verschieben; fehlt, wenn die Person den Termin nicht ändern darf */
  moveUrl?: string;
  /** Seite, um den Termin jemand anderem zu übergeben */
  handoverUrl?: string;
  /** Seite, um für denselben Kunden einen weiteren Termin einzutragen */
  nextUrl?: string;
  /** Seite, auf der der Kunde seinen Termin sieht und absagt, zum Weitergeben ohne E-Mail */
  manageUrl?: string;
  /** Ist der Kunde als nicht erschienen vermerkt? Fehlt vor dem Termin und ohne Berechtigung. */
  missed?: boolean;
};

const MOVE = { seat: "Umbuchen", group: "Für alle verschieben" };
const CANCEL = { seat: "Platz absagen", group: "Für alle absagen" };

export function BookingMenu({ id, label, scope, inSeries, email, phone, meetingUrl, moveUrl, handoverUrl, nextUrl, manageUrl, missed }: Props) {
  // Wer nur zusehen darf, hat bei manchen Terminen nichts zur Auswahl
  if (![meetingUrl, email, phone, manageUrl, nextUrl, moveUrl].some(Boolean) && missed === undefined) return null;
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
      {phone && (
        <a href={phoneLink(phone)} className="menu-item">
          <Icon name="phone" className="h-4.5 w-4.5" />
          Anrufen
        </a>
      )}
      {manageUrl && <CopyButton value={manageUrl} label="Link für den Kunden kopieren" className="menu-item" />}
      {nextUrl && (
        <Link href={nextUrl} className="menu-item">
          <Icon name="plus" className="h-4.5 w-4.5" />
          Folgetermin eintragen
        </Link>
      )}
      {moveUrl && (
        <>
          <Link href={moveUrl} className="menu-item">
            <Icon name="repeat" className="h-4.5 w-4.5" />
            {scope ? MOVE[scope] : "Verschieben"}
          </Link>
          {handoverUrl && (
            <Link href={handoverUrl} className="menu-item">
              <Icon name="people" className="h-4.5 w-4.5" />
              Im Team übergeben
            </Link>
          )}
          <CancelButton id={id} label={label} scope={scope} inSeries={inSeries} text={scope && CANCEL[scope]} icon="close" className="menu-item text-bad" />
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
