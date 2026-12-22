"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "@/components/booking/request";

/** Absage durch den Kunden, mit Rückfrage */
export function CancelBookingButton({ token }: { token: string }) {
  const router = useRouter();
  const [step, setStep] = useState<"idle" | "ask" | "busy">("idle");
  const [error, setError] = useState<string | null>(null);

  async function cancel() {
    setStep("busy");
    setError(null);
    const res = await postJson(`/api/bookings/${token}/cancel`, {}, "Die Absage hat nicht geklappt. Bitte erneut versuchen.");
    if (res.ok) router.refresh();
    else {
      setError(res.error);
      setStep("ask");
    }
  }

  if (step === "idle") {
    return <button type="button" className="btn-secondary" onClick={() => setStep("ask")}>Termin absagen</button>;
  }
  return (
    <div className="step-in basis-full space-y-3 rounded-xl bg-raised p-4">
      <p className="text-sm font-semibold">Termin wirklich absagen?</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-danger" disabled={step === "busy"} onClick={cancel}>
          {step === "busy" ? "Wird abgesagt…" : "Ja, absagen"}
        </button>
        <button type="button" className="btn-secondary" disabled={step === "busy"} onClick={() => setStep("idle")}>Termin behalten</button>
      </div>
      {error && <p className="text-sm text-bad" role="alert">{error}</p>}
    </div>
  );
}
