"use client";

import { useState } from "react";
import type { Booked } from "@/lib/bookedResult";
import { t, type Anrede } from "@/lib/salutation";
import { BackButton } from "./BackButton";
import { postJson } from "./request";

export function RescheduleConfirm({
  token,
  start,
  pending,
  asRequest,
  anrede,
  onBack,
  onDone,
}: {
  token: string;
  start: number;
  /** Geändert wird eine offene Anfrage */
  pending: boolean;
  /** Ein Gastgeber muss der neuen Zeit zustimmen */
  asRequest?: boolean;
  anrede?: Anrede;
  onBack: (taken: boolean) => void;
  onDone: (result: Booked) => void;
}) {
  const tx = t(anrede);
  const texts = pending
    ? { title: "Anfrage auf diese Zeit ändern?", text: tx.waitForConfirmation, button: "Anfrage ändern", busy: "Wird gesendet…" }
    : asRequest
      ? { title: "Diese Zeit anfragen?", text: `${tx.waitForConfirmation} ${tx.oldTimeStands}`, button: "Neue Zeit anfragen", busy: "Wird gesendet…" }
      : { title: "Termin auf diese Zeit verschieben?", text: "Der bisherige Termin wird danach automatisch abgesagt.", button: "Termin verschieben", busy: "Wird verschoben…" };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; taken: boolean } | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    const res = await postJson<Booked>(
      `/api/bookings/${token}/reschedule`,
      { start: new Date(start).toISOString() },
      "Das Verschieben hat nicht geklappt. Bitte erneut versuchen.",
    );
    setBusy(false);
    if (res.ok) onDone(res.data);
    else setError({ text: res.error, taken: res.status === 409 });
  }

  return (
    <div className="max-w-md">
      <BackButton onClick={() => onBack(!!error?.taken)}>Andere Zeit wählen</BackButton>
      <h2 className="text-xl font-bold">{texts.title}</h2>
      <p className="mt-2 text-soft">{texts.text}</p>
      {error && <p className="mt-4 rounded-lg bg-bad-wash p-3 text-sm text-bad" role="alert">{error.text}</p>}
      <button type="button" className="btn mt-6 min-h-12 w-full text-base" disabled={busy || error?.taken} onClick={submit}>
        {busy ? texts.busy : texts.button}
      </button>
    </div>
  );
}
