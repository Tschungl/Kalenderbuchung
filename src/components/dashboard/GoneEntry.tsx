"use client";

import { keepBooking, restoreBooking } from "@/app/dashboard/actions";
import { useT } from "@/components/TeamLanguage";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { both } from "@/lib/texts/team";
import { CancelButton, type Scope } from "./CancelButton";

type Props = { id: string; /** Beschreibt den Termin */ label: string; /** Wer noch mit ihm rechnet, z.B. „Kim“ oder „Die Teilnehmer“ */ who: string; scope?: Scope };

/** Was mit einem Termin werden soll, den jemand im Kalender gelöscht hat */
export function GoneEntry({ id, label, who, scope }: Props) {
  const t = useT();
  const booking = <input type="hidden" name="id" value={id} />;
  return (
    <div className="space-y-3">
      <p className="text-sm text-soft">{t(`${who} ${scope === "group" ? "rechnen" : "rechnet"} weiter mit diesem Termin. Fällt er aus? Bis zu deiner Antwort gehen keine Erinnerungen raus.`, `${who} still ${scope === "group" ? "expect" : "expects"} this appointment to take place. Is it cancelled? No reminders will be sent until you answer.`)}</p>
      <div className="flex flex-wrap items-start gap-2">
        <CancelButton id={id} label={label} scope={scope} text={both("Termin absagen", "Cancel appointment")} />
        <ActionForm action={restoreBooking} className="flex max-w-full flex-wrap gap-2">
          {booking}
          <SubmitButton className="btn-secondary" busy={t("Wird eingetragen…", "Adding…")}>{t("Wieder eintragen", "Put it back")}</SubmitButton>
        </ActionForm>
        <ActionForm action={keepBooking} className="flex max-w-full flex-wrap gap-2">
          {booking}
          <SubmitButton className="btn-secondary" busy={t("Einen Moment…", "One moment…")}>{t("Findet trotzdem statt", "It’s still going ahead")}</SubmitButton>
        </ActionForm>
      </div>
    </div>
  );
}
