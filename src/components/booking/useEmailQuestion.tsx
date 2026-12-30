"use client";

import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { likelyEmail } from "@/lib/emailTypo";
import { useTexts } from "./VoiceProvider";

/**
 * Sieht die E-Mail-Adresse vertippt aus, fragt das Formular vor dem Absenden einmal nach. Die Frage steht an der Stelle
 * des Knopfs zum Absenden. Beide Antworten senden das Formular ab, `setEmail` trägt vorher die gewählte Adresse ein.
 */
export function useEmailQuestion(setEmail: (email: string) => void) {
  const [doubt, setDoubt] = useState<{ typed: string; meant: string } | null>(null);
  /** Danach wurde schon gefragt */
  const sure = useRef("");

  /** Ohne `email` bleibt, was im Feld steht */
  function answer(form: HTMLFormElement, email?: string) {
    sure.current = email ?? doubt!.typed;
    flushSync(() => {
      setDoubt(null);
      if (email) setEmail(email);
    });
    form.requestSubmit();
  }

  return {
    /** true = noch nicht absenden, erst antwortet der Kunde */
    asks(typed: string) {
      const meant = typed === sure.current ? null : likelyEmail(typed);
      setDoubt(meant ? { typed, meant } : null);
      return !!meant;
    },
    /** Der Kunde ändert die Adresse selbst */
    drop: () => setDoubt(null),
    question: doubt && <Question meant={doubt.meant} onYes={(form) => answer(form, doubt.meant)} onNo={answer} />,
  };
}

/** Der Knopf mit dem Fokus ist gerade verschwunden. Von hier aus geht es mit der Tastatur weiter. */
const focus = (box: HTMLElement | null) => box?.focus();

function Question({ meant, onYes, onNo }: { meant: string; onYes: (form: HTMLFormElement) => void; onNo: (form: HTMLFormElement) => void }) {
  const tx = useTexts();
  const id = useId();
  // Wer doppelt auf den Knopf zum Absenden klickt, trifft mit dem zweiten Klick schon eine Antwort
  const on = (send: (form: HTMLFormElement) => void) => (e: React.MouseEvent<HTMLButtonElement>) => {
    if (e.detail < 2) send(e.currentTarget.form!);
  };
  // type="button": Sonst nähme die Eingabetaste in einem Feld die erste Antwort
  return (
    <div className="max-w-md rounded-xl bg-warn-wash p-4" role="group" aria-labelledby={id} tabIndex={-1} ref={focus}>
      <p id={id}>
        {tx.didYouMean} <strong className="block break-all">{meant}</strong>
      </p>
      <div className="mt-4 grid gap-2">
        <button type="button" className="btn min-h-12" onClick={on(onYes)}>{tx.takeEmail}</button>
        <button type="button" className="btn-secondary min-h-12" onClick={on(onNo)}>{tx.keepEmail}</button>
      </div>
    </div>
  );
}
