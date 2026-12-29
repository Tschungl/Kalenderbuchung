"use client";

import { useId } from "react";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import type { ActionState } from "@/lib/formAction";

type Action = (state: ActionState, formData: FormData) => Promise<ActionState>;

export function RequestButtons({ accept, refuse, start, customer }: { accept: Action; refuse: Action; start: string; customer: string }) {
  const reason = useId();
  const shownTime = <input type="hidden" name="start" value={start} />;
  return (
    <div className="flex flex-wrap items-start gap-2">
      <ActionForm action={accept} className="flex max-w-full flex-wrap gap-2">
        {shownTime}
        <SubmitButton busy="Wird bestätigt…">Bestätigen</SubmitButton>
      </ActionForm>
      <ConfirmButton action={refuse} label="Ablehnen" title="Anfrage ablehnen?" text={`${customer} bekommt eine E-Mail und kann eine andere Zeit wählen.`} confirmLabel="Anfrage ablehnen">
        {shownTime}
        <label className="label mt-4" htmlFor={reason}>
          Grund <span className="font-normal text-muted">(optional, steht in der E-Mail)</span>
        </label>
        <textarea className="input" id={reason} name="reason" rows={2} maxLength={500} />
      </ConfirmButton>
    </div>
  );
}
