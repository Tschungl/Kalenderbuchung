"use client";

import { useState } from "react";
import { usePostJson } from "./request";
import { useTexts } from "./VoiceProvider";

/** Zustimmung zur Nachricht nach dem Termin zurücknehmen */
export function FollowUpStop({ token, org }: { token: string; org: string }) {
  const tx = useTexts();
  const postJson = usePostJson();
  const [step, setStep] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState<string | null>(null);

  async function stop() {
    setStep("busy");
    setError(null);
    const res = await postJson(`/api/bookings/${token}/stop-follow-up`, {});
    setStep(res.ok ? "done" : "idle");
    if (!res.ok) setError(res.error);
  }

  return (
    <div className="border-t border-line pt-5 text-sm text-soft">
      <p role="status">{step === "done" ? tx.followUpStopped : tx.followUpComing(org)}</p>
      {step !== "done" && <button type="button" className="link mt-1" disabled={step === "busy"} onClick={stop}>{tx.followUpStop}</button>}
      {error && <p className="mt-1 text-bad" role="alert">{error}</p>}
    </div>
  );
}
