"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { ActionState } from "@/lib/formAction";
import { ActionForm, SubmitButton } from "./ActionForm";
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
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // Der Dialog entsteht erst beim Öffnen, sonst stünde er in langen Listen pro Zeile im HTML
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {icon && <Icon name={icon} className="h-4.5 w-4.5" />}
        {label}
      </button>
      {open && (
        <dialog
          ref={dialog}
          onClose={(e) => {
            // Aus einem Menü heraus geöffnet: das Menü gleich mit schließen
            e.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover();
            setOpen(false);
          }}
          aria-labelledby={titleId}
          className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-2xl bg-surface p-6 text-left text-ink shadow-2xl backdrop:bg-black/45"
          onClick={(e) => {
            if (e.target === dialog.current) dialog.current.close();
          }}
        >
          <ActionForm action={action} onSuccess={() => dialog.current?.close()}>
            <h2 id={titleId} className="text-lg font-bold">{title}</h2>
            <p className="mt-2 whitespace-normal text-sm font-normal text-soft">{text}</p>
            {children}
            <div className="mb-2 mt-6 flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => dialog.current?.close()}>Abbrechen</button>
              <SubmitButton className="btn-danger" busy="Einen Moment…">{confirmLabel}</SubmitButton>
            </div>
          </ActionForm>
        </dialog>
      )}
    </>
  );
}
