"use client";

import { useId } from "react";
import { useT } from "@/components/TeamLanguage";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import type { ActionState } from "@/lib/formAction";

type Action = (state: ActionState, formData: FormData) => Promise<ActionState>;

export function RequestButtons({ accept, refuse, start, customer }: { accept: Action; refuse: Action; start: string; customer: string }) {
  const t = useT();
  const reason = useId();
  const shownTime = <input type="hidden" name="start" value={start} />;
  return (
    <div className="flex flex-wrap items-start gap-2">
      <ActionForm action={accept} className="flex max-w-full flex-wrap gap-2">
        {shownTime}
        <SubmitButton busy={t("Wird bestätigt…", "Confirming…")}>{t("Bestätigen", "Confirm")}</SubmitButton>
      </ActionForm>
      <ConfirmButton action={refuse} label={t("Ablehnen", "Decline")} title={t("Anfrage ablehnen?", "Decline request?")} text={t(`${customer} bekommt eine E-Mail und kann eine andere Zeit wählen.`, `${customer} will receive an email and can choose another time.`)} confirmLabel={t("Anfrage ablehnen", "Decline request")}>
        {shownTime}
        <label className="label mt-4" htmlFor={reason}>
          {t("Grund ", "Reason ")}<span className="font-normal text-muted">{t("(optional, steht in der E-Mail)", "(optional, included in the email)")}</span>
        </label>
        <textarea className="input" id={reason} name="reason" rows={2} maxLength={500} />
      </ConfirmButton>
    </div>
  );
}
