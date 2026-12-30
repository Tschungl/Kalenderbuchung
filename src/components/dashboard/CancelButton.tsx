"use client";

import { cancelBookingFromDashboard } from "@/app/dashboard/actions";
import { ConfirmButton } from "@/components/ui/ConfirmButton";

type Props = { id: string; /** Beschreibt den Termin, z.B. „Beratung mit Kim am Montag, 10:00 Uhr“ */ label: string } & Pick<React.ComponentProps<typeof ConfirmButton>, "className" | "icon"> & {
    text?: string;
  };

/** Sagt einen Termin nach Rückfrage ab, auf Wunsch mit Begründung */
export function CancelButton({ id, label, text = "Absagen", ...look }: Props) {
  return (
    <ConfirmButton
      {...look}
      action={cancelBookingFromDashboard}
      label={text}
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
  );
}
