"use client";

import { cancelBookingFromDashboard } from "@/app/dashboard/actions";
import { ConfirmButton } from "@/components/ui/ConfirmButton";

/** Absage durch das Team. `label` beschreibt den Termin, z.B. „Beratung mit Kim am Montag“. */
export function CancelBooking({ id, label }: { id: string; label: string }) {
  return (
    <ConfirmButton
      action={cancelBookingFromDashboard}
      label="Absagen"
      className="btn-secondary btn-sm"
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
