"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { useT } from "@/components/TeamLanguage";
import { Icon } from "./Icon";

const GAP = 6;
const EDGE = 8;

/**
 * Knopf „…“ mit weiteren Aktionen. Links und Elemente mit `data-close` schließen das Menü,
 * eine Rückfrage (ConfirmButton) schließt es erst mit dem Dialog.
 */
export function Menu({ label, children, className = "btn-icon" }: { label: string; children: React.ReactNode; className?: string }) {
  const t = useT();
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    if (!open) return;
    const menu = panel.current!;
    // Das Menü steht fest im Fenster und folgt beim Scrollen seinem Knopf
    const place = () => {
      const from = button.current!.getBoundingClientRect();
      const visible = from.bottom > 0 && from.top < window.innerHeight;
      if (!visible && !menu.querySelector("dialog[open]")) return menu.hidePopover();
      const below = from.bottom + GAP;
      const fits = below + menu.offsetHeight + EDGE <= window.innerHeight;
      menu.style.top = `${fits ? below : Math.max(EDGE, from.top - GAP - menu.offsetHeight)}px`;
      menu.style.left = `${Math.max(EDGE, from.right - menu.offsetWidth)}px`;
    };
    // Der Browser zeigt das Menü erst nach diesem Aufruf, vorher hat es keine Größe
    const frame = requestAnimationFrame(place);
    window.addEventListener("scroll", place, { passive: true });
    window.addEventListener("resize", place);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
    };
  }, [open]);

  return (
    <>
      <button ref={button} type="button" className={className} aria-label={label} title={t("Mehr", "More")} popoverTarget={id}>
        <Icon name="more" />
      </button>
      <div
        ref={panel}
        id={id}
        popover="auto"
        className="menu"
        onBeforeToggle={(e) => {
          // Dialoge im Menü melden sich hier auch
          if (e.target === e.currentTarget && e.newState === "open") setOpen(true);
        }}
        onToggle={(e) => {
          if (e.target === e.currentTarget && e.newState === "closed") setOpen(false);
        }}
        onClick={(e) => {
          if ((e.target as Element).closest("a, [data-close]")) panel.current?.hidePopover();
        }}
      >
        {/* Inhalt erst beim Öffnen: In langen Listen stünde er sonst in jeder Zeile im HTML */}
        {open && children}
      </div>
    </>
  );
}
