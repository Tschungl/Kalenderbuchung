import { useEarlyInput } from "@/components/ui/useEarlyInput";
import { useTexts } from "./VoiceProvider";

/** Auswahl der Länge, wenn ein Meeting-Typ mehrere anbietet */
export function DurationPicker({ durations, value, onChange }: { durations: number[]; value: number; onChange: (minutes: number) => void }) {
  const tx = useTexts();
  const ref = useEarlyInput<HTMLFieldSetElement>();
  return (
    <fieldset ref={ref} className="mt-4">
      <legend className="label">{tx.duration}</legend>
      <div className="flex flex-wrap gap-2">
        {durations.map((minutes) => (
          <label key={minutes} className="pill">
            <input type="radio" name="duration" value={minutes} checked={minutes === value} onChange={() => onChange(minutes)} />
            {minutes} {tx.min}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
