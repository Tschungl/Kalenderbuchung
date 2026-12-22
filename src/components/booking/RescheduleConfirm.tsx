"use client";

import { useState } from "react";
import { BackButton } from "./BackButton";
import type { BookingResult } from "./BookingForm";
import { postJson } from "./request";

export function RescheduleConfirm({
  token,
  start,
  onBack,
  onDone,
}: {
  token: string;
  start: number;
  onBack: (taken: boolean) => void;
  onDone: (result: BookingResult) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; taken: boolean } | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    const res = await postJson<{ meetingUrl: string | null; manageToken: string }>(
      `/api/bookings/${token}/reschedule`,
      { start: new Date(start).toISOString() },
      "Das Verschieben hat nicht geklappt. Bitte erneut versuchen.",
    );
    setBusy(false);
    if (res.ok) onDone({ ...res.data, start, guestNames: [] });
    else setError({ text: res.error, taken: res.status === 409 });
  }

  return (
    <div className="max-w-md">
      <BackButton onClick={() => onBack(!!error?.taken)}>Andere Zeit wählen</BackButton>
      <h2 className="text-xl font-bold">Termin auf diese Zeit verschieben?</h2>
      <p className="mt-2 text-soft">Der bisherige Termin wird danach automatisch abgesagt.</p>
      {error && <p className="mt-4 rounded-lg bg-bad-wash p-3 text-sm text-bad" role="alert">{error.text}</p>}
      <button type="button" className="btn mt-6 min-h-12 w-full text-base" disabled={busy || error?.taken} onClick={submit}>
        {busy ? "Wird verschoben…" : "Termin verschieben"}
      </button>
    </div>
  );
}
