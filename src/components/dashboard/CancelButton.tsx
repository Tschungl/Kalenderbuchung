"use client";

import { cancelBookingFromDashboard } from "@/app/dashboard/actions";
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
  text?: string;
} & Pick<React.ComponentProps<typeof ConfirmButton>, "className" | "icon">;

/** Sagt einen Termin nach Rückfrage ab, auf Wunsch mit Begründung */
export function CancelButton({ id, label, scope, text = "Absagen", ...look }: Props) {
  const texts = TEXTS[scope ?? "one"];
  return (
    <ConfirmButton {...look} action={cancelBookingFromDashboard} label={text} title={texts.title} text={`${label}. ${texts.text}`} confirmLabel={texts.confirm}>
      <input type="hidden" name="id" value={id} />
      <label className="label mt-4" htmlFor={`grund-${id}`}>
        Grund <span className="font-normal text-muted">(optional, steht in der E-Mail)</span>
      </label>
      <textarea className="input" id={`grund-${id}`} name="reason" rows={2} maxLength={500} />
    </ConfirmButton>
  );
}
