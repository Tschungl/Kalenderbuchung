"use client";

import { keepDeclinedBooking } from "@/app/dashboard/actions";
import { useT } from "@/components/TeamLanguage";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { both } from "@/lib/texts/team";
import { CancelButton } from "./CancelButton";

type Props = { id: string; /** Beschreibt den Termin */ label: string; /** Name des Kunden */ who: string };

/** Was mit einem Termin werden soll, den der Kunde in seinem eigenen Kalender abgesagt hat */
export function DeclinedEntry({ id, label, who }: Props) {
  const t = useT();
  return (
    <div className="space-y-3">
      <p className="text-sm text-soft">{who}{t(" hat im eigenen Kalender abgesagt. Fällt der Termin aus? Bis zu deiner Antwort bleibt die Zeit belegt, und es gehen keine Erinnerungen raus.", " cancelled in their own calendar. Is the appointment cancelled? Until you answer, the time stays taken and no reminders are sent.")}</p>
      <div className="flex flex-wrap items-start gap-2">
        <CancelButton id={id} label={label} text={both("Termin absagen", "Cancel appointment")} />
        <ActionForm action={keepDeclinedBooking} className="flex max-w-full flex-wrap gap-2">
          <input type="hidden" name="id" value={id} />
          <SubmitButton className="btn-secondary" busy={t("Einen Moment…", "One moment…")}>{t("Findet trotzdem statt", "It’s still going ahead")}</SubmitButton>
        </ActionForm>
      </div>
    </div>
  );
}
