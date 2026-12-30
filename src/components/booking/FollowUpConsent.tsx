import { useTexts } from "./VoiceProvider";

/** Zustimmung zu einer Nachricht nach dem Termin. Sie muss freiwillig sein, deshalb ist nie etwas vorausgewählt. */
export function FollowUpConsent({ org, ...input }: { org: string } & Pick<React.ComponentProps<"input">, "checked" | "onChange">) {
  const tx = useTexts();
  return (
    <label className="flex items-start gap-3 text-sm">
      <input {...input} type="checkbox" name="followUpAllowed" className="mt-0.5" />
      <span>{tx.followUpConsent(org)}</span>
    </label>
  );
}
