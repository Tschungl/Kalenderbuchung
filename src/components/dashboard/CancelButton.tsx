"use client";

import { cancelBookingFromDashboard, cancelSeriesFromDashboard } from "@/app/dashboard/actions";
import { useT } from "@/components/TeamLanguage";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { both, type Both } from "@/lib/texts/team";

/** Bei Gruppenterminen: der Platz eines Kunden oder der ganze Termin */
export type Scope = "seat" | "group";

const TEXTS = {
  one: { title: both("Termin absagen?", "Cancel appointment?"), text: both("Der Termin wird aus den Kalendern gelöscht und alle Beteiligten bekommen eine E-Mail.", "The appointment will be deleted from the calendars and everyone involved will receive an email."), confirm: both("Termin absagen", "Cancel appointment") },
  seat: { title: both("Platz absagen?", "Cancel place?"), text: both("Der Platz wird wieder frei, Kunde und Gastgeber bekommen eine E-Mail. Für alle anderen ändert sich nichts.", "The place becomes free again, and the customer and host receive an email. Nothing changes for everyone else."), confirm: both("Platz absagen", "Cancel place") },
  group: { title: both("Für alle absagen?", "Cancel for everyone?"), text: both("Der Termin wird aus den Kalendern gelöscht und alle Teilnehmer bekommen eine E-Mail.", "The appointment will be deleted from the calendars and all participants will receive an email."), confirm: both("Für alle absagen", "Cancel for everyone") },
};

type Props = {
  /** Buchung oder ganzer Gruppentermin */
  id: string;
  /** Beschreibt den Termin, z.B. „Beratung mit Kim am Montag, 10:00 Uhr“ */
  label: string;
  scope?: Scope;
  /** Einer von mehreren, die zusammen eingetragen wurden */
  inSeries?: boolean;
  text?: Both;
} & Pick<React.ComponentProps<typeof ConfirmButton>, "className" | "icon">;

/** Sagt einen Termin nach Rückfrage ab, auf Wunsch mit Begründung */
export function CancelButton({ id, label, scope, inSeries, text = both("Absagen", "Cancel"), ...look }: Props) {
  const t = useT();
  const texts = TEXTS[scope ?? "one"];
  const others = inSeries && scope !== "group" ? t(" Die anderen Termine der Serie bleiben.", " The other appointments in the series will remain.") : "";
  return (
    <ConfirmButton {...look} action={cancelBookingFromDashboard} label={t(text)} title={t(texts.title)} text={`${label}. ${t(texts.text)}${others}`} confirmLabel={t(texts.confirm)}>
      <input type="hidden" name="id" value={id} />
      <Reason id={`grund-${id}`} />
    </ConfirmButton>
  );
}

/** Sagt von einer Serie alles ab diesem Termin auf einmal ab. `following`: Davor gibt es noch welche, die bleiben. */
export function CancelSeries({ id, count, label, following }: { id: string; count: number; label: string; following: boolean }) {
  const t = useT();
  return (
    <ConfirmButton
      action={cancelSeriesFromDashboard}
      className="btn-secondary btn-sm"
      icon="close"
      label={following ? t("Diesen und alle folgenden absagen", "Cancel this and all following") : count === 2 ? t("Beide absagen", "Cancel both") : t(`Alle ${count} absagen`, `Cancel all ${count}`)}
      title={t(`${count} Termine absagen?`, `Cancel ${count} appointments?`)}
      text={t(`${label}. Die Termine werden aus den Kalendern gelöscht, und alle Beteiligten bekommen dazu eine einzige E-Mail.`, `${label}. The appointments will be deleted from the calendars, and everyone involved will receive a single email about it.`)}
      confirmLabel={t(`${count} Termine absagen`, `Cancel ${count} appointments`)}
    >
      <input type="hidden" name="id" value={id} />
      <Reason id={`grund-serie-${id}`} />
    </ConfirmButton>
  );
}

function Reason({ id }: { id: string }) {
  const t = useT();
  return (
  <>
    <label className="label mt-4" htmlFor={id}>
      {t("Grund ", "Reason ")}<span className="font-normal text-muted">{t("(optional, steht in der E-Mail)", "(optional, included in the email)")}</span>
    </label>
    <textarea className="input" id={id} name="reason" rows={2} maxLength={500} />
  </>
  );
}
