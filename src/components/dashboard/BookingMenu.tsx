"use client";

import Link from "next/link";
import { markNoShow } from "@/app/dashboard/actions";
import { useT } from "@/components/TeamLanguage";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { CopyButton } from "@/components/ui/CopyButton";
import { Icon } from "@/components/ui/Icon";
import { Menu } from "@/components/ui/Menu";
import { phoneLink } from "@/lib/phone";
import { both } from "@/lib/texts/team";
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

const MOVE = { seat: both("Umbuchen", "Move"), group: both("Für alle verschieben", "Reschedule for everyone") };
const CANCEL = { seat: both("Platz absagen", "Cancel place"), group: both("Für alle absagen", "Cancel for everyone") };

export function BookingMenu({ id, label, scope, inSeries, email, phone, meetingUrl, moveUrl, handoverUrl, nextUrl, manageUrl, missed }: Props) {
  const t = useT();
  // Wer nur zusehen darf, hat bei manchen Terminen nichts zur Auswahl
  if (![meetingUrl, email, phone, manageUrl, nextUrl, moveUrl].some(Boolean) && missed === undefined) return null;
  return (
    <Menu label={t(`Weitere Aktionen: ${label}`, `More actions: ${label}`)}>
      {meetingUrl && (
        <a href={meetingUrl} target="_blank" rel="noreferrer" className="menu-item">
          <Icon name="video" className="h-4.5 w-4.5" />
          {t("Videokonferenz öffnen", "Open video call")}
        </a>
      )}
      {email && (
        <a href={`mailto:${email}`} className="menu-item">
          <Icon name="mail" className="h-4.5 w-4.5" />
          {t("E-Mail schreiben", "Write email")}
        </a>
      )}
      {phone && (
        <a href={phoneLink(phone)} className="menu-item">
          <Icon name="phone" className="h-4.5 w-4.5" />
          {t("Anrufen", "Call")}
        </a>
      )}
      {manageUrl && <CopyButton value={manageUrl} label={t("Link für den Kunden kopieren", "Copy link for the customer")} className="menu-item" />}
      {nextUrl && (
        <Link href={nextUrl} className="menu-item">
          <Icon name="plus" className="h-4.5 w-4.5" />
          {t("Folgetermin eintragen", "Add follow-up appointment")}
        </Link>
      )}
      {moveUrl && (
        <>
          <Link href={moveUrl} className="menu-item">
            <Icon name="repeat" className="h-4.5 w-4.5" />
            {scope ? t(MOVE[scope]) : t("Verschieben", "Reschedule")}
          </Link>
          {handoverUrl && (
            <Link href={handoverUrl} className="menu-item">
              <Icon name="people" className="h-4.5 w-4.5" />
              {t("Im Team übergeben", "Hand over within the team")}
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
            {missed ? t("War doch da", "Did show up") : t("Nicht erschienen", "No-show")}
          </SubmitButton>
        </ActionForm>
      )}
    </Menu>
  );
}
