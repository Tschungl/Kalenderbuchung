"use client";

import { useEffect } from "react";

const post = (message: object) => window.parent.postMessage(message, "*");

/** Verbindet die eingebettete Buchungsseite mit public/embed.js auf der fremden Webseite. */
export function EmbedBridge() {
  useEffect(() => {
    if (window.parent === window) return;
    // Höhe melden, damit der iframe ohne eigenen Scrollbalken passt
    const el = document.querySelector<HTMLElement>(".branded") ?? document.body;
    const report = () => post({ type: "kalender:resize", height: el.getBoundingClientRect().height });
    const observer = new ResizeObserver(report);
    observer.observe(el);
    report();
    // Tasten kommen bei der fremden Seite nicht an, solange jemand hier im Formular ist
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) post({ type: "kalender:close" });
    };
    document.addEventListener("keydown", onKey);
    return () => {
      observer.disconnect();
      document.removeEventListener("keydown", onKey);
    };
  }, []);
  return null;
}
