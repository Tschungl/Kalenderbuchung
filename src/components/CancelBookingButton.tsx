"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "@/components/booking/request";

const TERMIN = { open: "Termin absagen", ask: "Termin wirklich absagen?", yes: "Ja, absagen", busy: "Wird abgesagt…", no: "Termin behalten" };
const ANFRAGE = { open: "Anfrage zurückziehen", ask: "Anfrage wirklich zurückziehen?", yes: "Ja, zurückziehen", busy: "Wird zurückgezogen…", no: "Anfrage behalten" };

/** Absage durch den Kunden, mit Rückfrage. `pending`: Der Termin ist erst angefragt. */
export function CancelBookingButton({ token, pending }: { token: string; pending?: boolean }) {
  const text = pending ? ANFRAGE : TERMIN;
  const router = useRouter();
  const [step, setStep] = useState<"idle" | "ask" | "busy">("idle");
  const [error, setError] = useState<string | null>(null);

  async function cancel(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const reason = new FormData(e.currentTarget).get("reason") || undefined;
    setStep("busy");
    setError(null);
    const res = await postJson(`/api/bookings/${token}/cancel`, { reason }, "Das hat nicht geklappt. Bitte erneut versuchen.");
    if (res.ok) router.refresh();
    else {
      setError(res.error);
      setStep("ask");
    }
  }

  if (step === "idle") {
    return <button type="button" className="btn-secondary" onClick={() => setStep("ask")}>{text.open}</button>;
  }
  return (
    <form className="step-in basis-full space-y-4 rounded-xl bg-raised p-4" onSubmit={cancel}>
      <p className="font-semibold">{text.ask}</p>
      <div>
        <label className="label" htmlFor="reason">Grund <span className="font-normal text-muted">(optional)</span></label>
        <textarea className="input" id="reason" name="reason" rows={2} maxLength={500} autoFocus />
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="btn-danger" disabled={step === "busy"}>{step === "busy" ? text.busy : text.yes}</button>
        <button type="button" className="btn-secondary" disabled={step === "busy"} onClick={() => setStep("idle")}>{text.no}</button>
      </div>
      {error && <p className="text-sm text-bad" role="alert">{error}</p>}
    </form>
  );
}
