import { useId } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { Select } from "@/components/ui/Select";
import { useEarlyInput } from "@/components/ui/useEarlyInput";
import type { HostOption } from "@/lib/wish";
import { useTexts } from "./VoiceProvider";

/** So viele Personen stehen höchstens nebeneinander, sonst wird es eine Liste zum Aufklappen */
const SIDE_BY_SIDE = 8;

/** Auswahl der Person, wenn Kunden sich aussuchen, bei wem der Termin ist. Leer = egal */
export function HostChoice({ hosts, value, onChange }: { hosts: HostOption[]; value: string; onChange: (id: string) => void }) {
  const tx = useTexts();
  const ref = useEarlyInput<HTMLDivElement>();
  const id = useId();
  const choices = [{ id: "", name: tx.anyone }, ...hosts];
  return (
    <div ref={ref} className="mt-4">
      {hosts.length > SIDE_BY_SIDE ? (
        <>
          <label className="label" htmlFor={id}>{tx.withWhom}</label>
          <Select id={id} className="max-w-sm" value={value} onChange={(e) => onChange(e.target.value)}>
            {choices.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </>
      ) : (
        <fieldset>
          <legend className="label">{tx.withWhom}</legend>
          <div className="flex flex-wrap gap-2">
            {choices.map((c) => (
              <label key={c.id} className="pill max-w-full">
                <input type="radio" name="host" value={c.id} checked={c.id === value} onChange={() => onChange(c.id)} />
                {c.id && <Avatar name={c.name} className="-ml-1.5 mr-2 h-7 w-7 text-[0.6875rem]" />}
                <span className="truncate">{c.name}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
    </div>
  );
}
