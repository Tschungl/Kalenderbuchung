"use client";

import { useEffect, useId, type RefObject } from "react";

type Props = {
  /** Gehört dem Aufrufer, damit er das Fenster schließen kann */
  dialog: RefObject<HTMLDialogElement | null>;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
};

/** Fenster über der Seite. Erst beim Öffnen einbauen, sonst stünde es in langen Listen pro Zeile im HTML. */
export function Dialog({ dialog, title, onClose, children }: Props) {
  const titleId = useId();
  useEffect(() => dialog.current?.showModal(), [dialog]);
  return (
    <dialog
      ref={dialog}
      onClose={(e) => {
        // Aus einem Menü heraus geöffnet: das Menü gleich mit schließen
        e.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover();
        onClose();
      }}
      aria-labelledby={titleId}
      className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-2xl bg-surface p-6 text-left text-ink shadow-2xl backdrop:bg-black/45"
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
    >
      <h2 id={titleId} className="text-lg font-bold">{title}</h2>
      {children}
    </dialog>
  );
}
