import { useState } from "react";
import { useT } from "@/components/TeamLanguage";
import { Switch } from "@/components/ui/Switch";
import { MAX_DURATION_MIN } from "@/lib/availability";

const USUAL = [15, 30, 45, 60, 90];
const CHOICES = [15, 20, 30, 45, 60, 75, 90, 120, 180, 240];

/** Dauer eines Termins, auf Wunsch mit weiteren Längen, unter denen Kunden wählen. `fixed`: Bei Gruppen ist sie für alle gleich. */
export function DurationFields({ durationMin, moreDurations, fixed }: { durationMin: number; moreDurations: number[]; fixed: boolean }) {
  const t = useT();
  const [duration, setDuration] = useState(String(durationMin));
  const [choose, setChoose] = useState(moreDurations.length > 0);
  const [more, setMore] = useState(moreDurations);
  const usual = Number(duration);
  return (
    <>
      <fieldset>
        <legend className="label">{t("Dauer", "Duration")}</legend>
        <div className="flex flex-wrap items-center gap-2">
          {USUAL.map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={usual === n}
              onClick={() => setDuration(String(n))}
              className={`min-h-10 rounded-lg border px-3 text-sm font-semibold tabular-nums ${usual === n ? "border-accent bg-accent text-on-accent" : "border-line-strong hover:border-muted"}`}
            >
              {n}{t(" Min.", " min")}
            </button>
          ))}
          <label className="flex items-center gap-2 text-sm text-soft">
            <input className="input w-20" type="number" name="durationMin" min={5} max={MAX_DURATION_MIN} required value={duration} onChange={(e) => setDuration(e.target.value)} aria-label={t("Dauer in Minuten", "Duration in minutes")} />
            {t("Minuten", "minutes")}
          </label>
        </div>
      </fieldset>
      {!fixed && (
        <Switch
          name="chooseDuration"
          label={t("Kunden wählen die Dauer selbst", "Customers choose the duration themselves")}
          hint={t("Auf der Buchungsseite stehen dann mehrere Längen zur Wahl.", "The booking page then offers several lengths.")}
          checked={choose}
          onChange={(e) => setChoose(e.target.checked)}
        />
      )}
      {choose && !fixed && (
        <fieldset>
          <legend className="label">{t("Zur Wahl stehen", "Available options")}</legend>
          <div className="flex flex-wrap gap-2">
            {[...new Set([...CHOICES, ...more, usual || durationMin])].sort((a, b) => a - b).map((n) => (
              <label key={n} className="pill">
                {/* Die Dauer oben gehört immer dazu */}
                <input
                  type="checkbox"
                  name="moreDurations"
                  value={n}
                  checked={n === usual || more.includes(n)}
                  disabled={n === usual}
                  onChange={(e) => setMore(e.target.checked ? [...more, n] : more.filter((m) => m !== n))}
                />
                {n}{t(" Min.", " min")}
              </label>
            ))}
          </div>
          <p className="hint">{t("Ausgewählt ist am Anfang die Dauer von oben, also ", "The duration above is preselected, i.e. ")}{usual || durationMin}{t(" Minuten.", " minutes.")}</p>
        </fieldset>
      )}
    </>
  );
}
