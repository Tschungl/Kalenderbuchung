import { useT } from "@/components/TeamLanguage";
import { Switch } from "@/components/ui/Switch";
import { MAX_SEATS } from "@/lib/seats";

const USUAL_SEATS = 10;

/** Ob ein Termin einem Kunden gehört oder mehrere zusammen kommen, zum Beispiel zu einem Kurs */
export function GroupFields({ group, onChange, seats, showSeats }: { group: boolean; onChange: (group: boolean) => void; seats: number; showSeats: boolean }) {
  const t = useT();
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
        <legend className="label">{t("Wer kommt zu einem Termin?", "Who comes to an appointment?")}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {choice(false, t("Ein Kunde", "One customer"), t("Jeder Termin gehört der Person, die ihn bucht.", "Each appointment belongs to the person who books it."))}
          {choice(true, t("Eine Gruppe", "A group"), t("Mehrere Kunden buchen denselben Termin, zum Beispiel einen Kurs.", "Several customers book the same appointment, for example a class."))}
        </div>
        {group && <p className="hint">{t("Bestätigen, wählbare Dauer und KI-Assistent gibt es nur bei einzelnen Kunden.", "Confirmation, a choice of durations and the AI assistant are only available for individual customers.")}</p>}
      </fieldset>
      {group && (
        <>
          <div>
            <label className="label" htmlFor="seats">{t("Plätze pro Termin", "Places per appointment")}</label>
            <input className="input w-24" id="seats" name="seats" type="number" min={2} max={MAX_SEATS} required defaultValue={seats > 1 ? seats : USUAL_SEATS} />
            <p className="hint">{t("Auch mitgebrachte Personen belegen einen Platz. Kunden erfahren nicht, wer sonst noch kommt.", "Each guest also takes up a place. Customers don’t find out who else is coming.")}</p>
          </div>
          <Switch name="showSeats" label={t("Freie Plätze anzeigen", "Show free places")} hint={t("Kunden sehen bei jeder Zeit, wie viele Plätze noch frei sind.", "Customers see how many places are left for each time.")} defaultChecked={showSeats} />
        </>
      )}
    </>
  );
}
