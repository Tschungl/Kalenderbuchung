"use client";

import { useState } from "react";
import type { Booked } from "@/lib/bookedResult";
import { BackButton } from "./BackButton";
import { usePostJson } from "./request";
import { useTexts } from "./VoiceProvider";

export function RescheduleConfirm({
  token,
  start,
  host,
  pending,
  asRequest,
  group,
  onBack,
  onDone,
}: {
  token: string;
  start: number;
  /** Ausgesuchte Person, leer = egal. Fehlt, wenn es nichts zu wählen gibt */
  host?: string;
  /** Geändert wird eine offene Anfrage */
  pending: boolean;
  /** Ein Gastgeber muss der neuen Zeit zustimmen */
  asRequest?: boolean;
  /** Zum selben Termin kommen auch andere Kunden */
  group?: boolean;
  onBack: (taken: boolean) => void;
  onDone: (result: Booked) => void;
}) {
  const tx = useTexts();
  const postJson = usePostJson();
  const texts = pending
    ? { ...tx.move.request, text: tx.waitForConfirmation, busy: tx.sending }
    : asRequest
      ? { ...tx.move.asRequest, text: `${tx.waitForConfirmation} ${tx.oldTimeStands}`, busy: tx.sending }
      : { ...tx.move.booking, ...(group && tx.move.group) };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; taken: boolean } | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    const res = await postJson<Booked>(`/api/bookings/${token}/reschedule`, { start: new Date(start).toISOString(), host }, tx.movingFailed, true);
    setBusy(false);
    if (res.ok) onDone(res.data);
    else setError({ text: res.error, taken: res.status === 409 });
  }

  return (
    <div className="max-w-md">
      <BackButton onClick={() => onBack(!!error?.taken)}>{tx.otherTime}</BackButton>
      <h2 className="text-xl font-bold">{texts.title}</h2>
      <p className="mt-2 text-soft">{texts.text}</p>
      {error && <p className="mt-4 rounded-lg bg-bad-wash p-3 text-sm text-bad" role="alert">{error.text}</p>}
      <button type="button" className="btn mt-6 min-h-12 w-full text-base" disabled={busy || error?.taken} onClick={submit}>
        {busy ? texts.busy : texts.button}
      </button>
    </div>
  );
}
