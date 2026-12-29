"use client";

import { useSyncExternalStore } from "react";
import { browserLanguage } from "@/lib/texts/voice";

const TEXTS = {
  DE: {
    lang: "de",
    heading: "Diese Seite konnte nicht geladen werden",
    text: "Bitte noch einmal versuchen. Schon gebuchte Termine sind davon nicht betroffen.",
    reload: "Erneut laden",
  },
  EN: {
    lang: "en",
    heading: "This page could not be loaded",
    text: "Please try again. Appointments that are already booked are not affected.",
    reload: "Reload",
  },
};

const unchanging = () => () => {};

/** Fehlerseite für Buchungsseiten; das Dashboard hat eine eigene. */
export default function PageError({ reset }: { error: Error; reset: () => void }) {
  const { lang, heading, text, reload } = TEXTS[useSyncExternalStore(unchanging, () => browserLanguage(navigator.languages.join(",")), () => "DE" as const)];
  return (
    <main lang={lang} className="app mx-auto max-w-lg px-6 py-24">
      <h1 className="text-3xl font-bold tracking-tight">{heading}</h1>
      <p className="mt-4 text-soft">{text}</p>
      <button type="button" className="btn mt-6" onClick={reset}>{reload}</button>
    </main>
  );
}
