"use client";

import { cancelBookingFromDashboard, cancelSeriesFromDashboard } from "@/app/dashboard/actions";
import { ConfirmButton } from "@/components/ui/ConfirmButton";

/** Bei Gruppenterminen: der Platz eines Kunden oder der ganze Termin */
export type Scope = "seat" | "group";

const TEXTS = {
  one: { title: "Termin absagen?", text: "Der Termin wird aus den Kalendern gelöscht und alle Beteiligten bekommen eine E-Mail.", confirm: "Termin absagen" },
  seat: { title: "Platz absagen?", text: "Der Platz wird wieder frei, Kunde und Gastgeber bekommen eine E-Mail. Für alle anderen ändert sich nichts.", confirm: "Platz absagen" },
  group: { title: "Für alle absagen?", text: "Der Termin wird aus den Kalendern gelöscht und alle Teilnehmer bekommen eine E-Mail.", confirm: "Für alle absagen" },
};

type Props = {
  /** Buchung oder ganzer Gruppentermin */
  id: string;
  /** Beschreibt den Termin, z.B. „Beratung mit Kim am Montag, 10:00 Uhr“ */
  label: string;
  scope?: Scope;
  /** Einer von mehreren, die zusammen eingetragen wurden */
  inSeries?: boolean;
  text?: string;
} & Pick<React.ComponentProps<typeof ConfirmButton>, "className" | "icon">;

/** Sagt einen Termin nach Rückfrage ab, auf Wunsch mit Begründung */
export function CancelButton({ id, label, scope, inSeries, text = "Absagen", ...look }: Props) {
  const texts = TEXTS[scope ?? "one"];
  const others = inSeries && scope !== "group" ? " Die anderen Termine der Serie bleiben." : "";
  return (
    <ConfirmButton {...look} action={cancelBookingFromDashboard} label={text} title={texts.title} text={`${label}. ${texts.text}${others}`} confirmLabel={texts.confirm}>
      <input type="hidden" name="id" value={id} />
      <Reason id={`grund-${id}`} />
    </ConfirmButton>
  );
}

/** Sagt von einer Serie alles ab diesem Termin auf einmal ab. `following`: Davor gibt es noch welche, die bleiben. */
export function CancelSeries({ id, count, label, following }: { id: string; count: number; label: string; following: boolean }) {
  return (
    <ConfirmButton
      action={cancelSeriesFromDashboard}
      className="btn-secondary btn-sm"
      icon="close"
      label={following ? "Diesen und alle folgenden absagen" : count === 2 ? "Beide absagen" : `Alle ${count} absagen`}
      title={`${count} Termine absagen?`}
      text={`${label}. Die Termine werden aus den Kalendern gelöscht, und alle Beteiligten bekommen dazu eine einzige E-Mail.`}
      confirmLabel={`${count} Termine absagen`}
    >
      <input type="hidden" name="id" value={id} />
      <Reason id={`grund-serie-${id}`} />
    </ConfirmButton>
  );
}

const Reason = ({ id }: { id: string }) => (
  <>
    <label className="label mt-4" htmlFor={id}>
      Grund <span className="font-normal text-muted">(optional, steht in der E-Mail)</span>
    </label>
    <textarea className="input" id={id} name="reason" rows={2} maxLength={500} />
  </>
);
