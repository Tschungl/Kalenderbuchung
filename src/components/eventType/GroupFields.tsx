import { Switch } from "@/components/ui/Switch";
import { MAX_SEATS } from "@/lib/seats";

const USUAL_SEATS = 10;

/** Ob ein Termin einem Kunden gehört oder mehrere zusammen kommen, zum Beispiel zu einem Kurs */
export function GroupFields({ group, onChange, seats, showSeats }: { group: boolean; onChange: (group: boolean) => void; seats: number; showSeats: boolean }) {
  const choice = (value: boolean, label: string, hint: string) => (
    <label className="choice">
      <input type="radio" name="kind" value={value ? "group" : "single"} checked={group === value} onChange={() => onChange(value)} className="mt-0.5" />
      <span>
        <span className="block font-semibold">{label}</span>
        <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted">{hint}</span>
      </span>
    </label>
  );
  return (
    <>
      <fieldset>
        <legend className="label">Wer kommt zu einem Termin?</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {choice(false, "Ein Kunde", "Jeder Termin gehört der Person, die ihn bucht.")}
          {choice(true, "Eine Gruppe", "Mehrere Kunden buchen denselben Termin, zum Beispiel einen Kurs.")}
        </div>
        {group && <p className="hint">Bestätigen, wählbare Dauer und KI-Assistent gibt es nur bei einzelnen Kunden.</p>}
      </fieldset>
      {group && (
        <>
          <div>
            <label className="label" htmlFor="seats">Plätze pro Termin</label>
            <input className="input w-24" id="seats" name="seats" type="number" min={2} max={MAX_SEATS} required defaultValue={seats > 1 ? seats : USUAL_SEATS} />
            <p className="hint">Auch mitgebrachte Personen belegen einen Platz. Kunden erfahren nicht, wer sonst noch kommt.</p>
          </div>
          <Switch name="showSeats" label="Freie Plätze anzeigen" hint="Kunden sehen bei jeder Zeit, wie viele Plätze noch frei sind." defaultChecked={showSeats} />
        </>
      )}
    </>
  );
}
