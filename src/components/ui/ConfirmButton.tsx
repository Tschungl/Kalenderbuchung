"use client";

import { useRef, useState } from "react";
import { useT } from "@/components/TeamLanguage";
import type { ActionState } from "@/lib/formAction";
import { ActionForm, SubmitButton } from "./ActionForm";
import { Dialog } from "./Dialog";
import { Icon, type IconName } from "./Icon";

/** Button mit Rückfrage für Schritte, die sich nicht zurücknehmen lassen. */
export function ConfirmButton({
  action,
  label,
  title,
  text,
  confirmLabel,
  className = "btn-secondary",
  icon,
  children,
}: {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  label: string;
  title: string;
  text: string;
  confirmLabel: string;
  className?: string;
  icon?: IconName;
  /** Weitere Eingaben im Dialog */
  children?: React.ReactNode;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const close = () => dialog.current?.close();
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {icon && <Icon name={icon} className="h-4.5 w-4.5" />}
        {label}
      </button>
      {open && (
        <Dialog dialog={dialog} title={title} onClose={() => setOpen(false)}>
          <ActionForm action={action} onSuccess={close}>
            <p className="mt-2 whitespace-normal text-sm font-normal text-soft">{text}</p>
            {children}
            <div className="mb-2 mt-6 flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={close}>{t("Abbrechen", "Cancel")}</button>
              <SubmitButton className="btn-danger" busy={t("Einen Moment…", "One moment…")}>{confirmLabel}</SubmitButton>
            </div>
          </ActionForm>
        </Dialog>
      )}
    </>
  );
}
