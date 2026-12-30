"use client";

import { useRef, useState } from "react";
import { ActionForm, FormMessage, SubmitButton } from "@/components/ui/ActionForm";
import { Dialog } from "@/components/ui/Dialog";
import { SaveBar } from "@/components/ui/SaveBar";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import { WarmLink } from "@/components/ui/WarmLink";
import type { Case } from "@/lib/absence";
import { CANCEL, FIELD, summary, type Days } from "@/lib/absencePlan";
import type { ActionState } from "@/lib/formAction";

type Shown = Case & { time: string };
type Props = {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  person: string;
  days: Days;
  /** Termine nach Tagen, wie sie in der Liste stehen */
  plan: { day: string; title: string; cases: Shown[] }[];
  /** Neue Buchungen lassen sich noch sperren. `checked`: So ist der Schalter gestellt. */
  block?: { checked: boolean; hint: string };
};

/** Der Vorschlag der App für jeden Termin */
const PROPOSED = "vorschlag";

/** Was mit den Terminen einer Abwesenheit passiert, jeder für sich oder alle auf einmal */
export function AbsencePlan({ action, person, days, plan, block }: Props) {
  const [forAll, setForAll] = useState(PROPOSED);
  const [single, setSingle] = useState<Record<string, string>>({});
  const [blocking, setBlocking] = useState(!!block?.checked);
  const [asking, setAsking] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  const cases = plan.flatMap((d) => d.cases).filter((c) => !c.first);
  // Nach dem Abschicken können die übrigen Termine andere Möglichkeiten haben als vorher
  const possible = (c: Case, to: string | undefined) => to === "" || to === CANCEL || c.options.some((o) => o.able && o.id === to);
  const choiceFor = (c: Case) => [single[c.key], forAll, c.proposal].find((to) => possible(c, to)) ?? "";
  const chosen = cases.map(choiceFor).filter(Boolean);
  const cancelled = chosen.filter((to) => to === CANCEL).length;
  const handed = chosen.length - cancelled;
  const colleagues = new Map(cases.flatMap((c) => c.options.filter((o) => o.able)).map((o) => [o.id, o.name]));
  const what = summary(handed, cancelled);

  return (
    <ActionForm
      action={async (state, formData) => {
        const result = await action(state, formData);
        setAsking(false);
        return result;
      }}
      hideMessage
      className="space-y-6"
    >
      <input type="hidden" name="person" value={person} />
      <input type="hidden" name="von" value={days.from} />
      <input type="hidden" name="bis" value={days.to} />
      {block && (
        <div className="card">
          <Switch name="sperren" label="Keine neuen Buchungen in dieser Zeit" hint={block.hint} checked={blocking} onChange={(e) => setBlocking(e.target.checked)} />
        </div>
      )}
      {cases.length > 1 && (
        <label className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
          <span className="font-semibold">Für alle Termine</span>
          <Select
            className="min-w-60"
            value={forAll}
            onChange={(e) => {
              setForAll(e.target.value);
              setSingle({});
            }}
          >
            <option value={PROPOSED}>Vorschlag übernehmen</option>
            {colleagues.size > 0 && (
              <optgroup label="Vertretung, wo es geht">
                {[...colleagues].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </optgroup>
            )}
            <option value="">Noch nichts ändern</option>
            <option value={CANCEL}>Allen Kunden absagen</option>
          </Select>
        </label>
      )}
      {plan.length > 0 && (
        <div className="card divide-y divide-line p-0">
          {plan.map(({ day, title, cases }) => (
            <section key={day} className="px-5 py-4">
              <h3 className="font-semibold">{title}</h3>
              <ul className="mt-3 space-y-4">
                {cases.map((c) => (
                  <li key={c.key} className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[6.5rem_minmax(0,1fr)_minmax(0,17rem)] sm:items-start">
                    <p className="tabular-nums text-soft sm:pt-2">{c.time}</p>
                    <p className="[overflow-wrap:anywhere] sm:pt-2">
                      <WarmLink href={c.href} className="font-semibold hover:underline">{c.who}</WarmLink>
                      <span className="block text-muted">{c.title}</span>
                    </p>
                    {c.first ? (
                      <p className="sm:pt-2">{c.first.text} <WarmLink href={c.first.href} className="link">{c.first.label}</WarmLink></p>
                    ) : (
                      <ChoiceFor appointment={c} value={choiceFor(c)} onChange={(to) => setSingle((all) => ({ ...all, [c.key]: to }))} />
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      {cases.length === 0 && !block ? (
        <FormMessage />
      ) : (
        <SaveBar>
          {chosen.length > 0 ? (
            <button type="button" className="btn" onClick={() => setAsking(true)}>{what}</button>
          ) : (
            <SubmitButton disabled={!blocking} busy="Einen Moment…">{block ? "Zeitraum sperren" : "Termine übergeben"}</SubmitButton>
          )}
        </SaveBar>
      )}
      {asking && (
        <Dialog dialog={dialog} title={`${what}?`} onClose={() => setAsking(false)}>
          <p className="mt-2 text-sm text-soft">
            {handed > 0 && "Die Kunden bekommen eine E-Mail mit der neuen Ansprechperson, die Zeiten bleiben gleich. "}
            {cancelled > 0 && `${cancelled === 1 && !handed ? "Der Kunde bekommt" : "Wem du absagst, der bekommt"} eine E-Mail mit einem Link für eine neue Buchung. Eine Absage lässt sich nicht zurücknehmen.`}
          </p>
          {handed > 0 && <Message name="note" label="Nachricht an die Vertretung" />}
          {cancelled > 0 && <Message name="reason" label="Nachricht an Kunden, denen du absagst" />}
          <div className="mt-6 flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => dialog.current?.close()}>Abbrechen</button>
            <SubmitButton className={handed ? "btn" : "btn-danger"} busy="Einen Moment…">{!cancelled ? "Übergeben" : !handed ? "Absagen" : "Übergeben und absagen"}</SubmitButton>
          </div>
        </Dialog>
      )}
    </ActionForm>
  );
}

function Message({ name, label }: { name: string; label: string }) {
  return (
    <label className="mt-4 block">
      <span className="label">{label} <span className="font-normal text-muted">(optional)</span></span>
      <textarea className="input" name={name} rows={3} maxLength={500} />
    </label>
  );
}

function ChoiceFor({ appointment: c, value, onChange }: { appointment: Shown; value: string; onChange: (to: string) => void }) {
  const [able, unable] = [true, false].map((yes) => c.options.filter((o) => o.able === yes));
  const picked = able.find((o) => o.id === value);
  const nobody = able.length ? "Kein Vorschlag, denn regulär hat da niemand Zeit." : "Zu dieser Zeit kann niemand übernehmen.";
  const hint = picked?.note ?? c.note ?? (c.options.length > 0 && !c.proposal ? nobody : undefined);
  return (
    <div>
      <Select name={FIELD + c.key} value={value} onChange={(e) => onChange(e.target.value)} aria-label={`${c.time}, ${c.who}: Was soll passieren?`}>
        <option value="">Noch nichts ändern</option>
        {able.length > 0 && (
          <optgroup label="Übergeben an">
            {able.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </optgroup>
        )}
        <option value={CANCEL}>Dem Kunden absagen</option>
        {unable.length > 0 && (
          <optgroup label="Können nicht">
            {unable.map((o) => <option key={o.id} value={o.id} disabled>{o.name}: {o.note}</option>)}
          </optgroup>
        )}
      </Select>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}
