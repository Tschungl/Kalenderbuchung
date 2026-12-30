"use client";

import { useRef, useState } from "react";
import { useT } from "@/components/TeamLanguage";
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
  const t = useT();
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
  const what = summary(handed, cancelled, t);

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
          <Switch name="sperren" label={t("Keine neuen Buchungen in dieser Zeit", "No new bookings during this time")} hint={block.hint} checked={blocking} onChange={(e) => setBlocking(e.target.checked)} />
        </div>
      )}
      {cases.length > 1 && (
        <label className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
          <span className="font-semibold">{t("Für alle Termine", "For all appointments")}</span>
          <Select
            className="min-w-60"
            value={forAll}
            onChange={(e) => {
              setForAll(e.target.value);
              setSingle({});
            }}
          >
            <option value={PROPOSED}>{t("Vorschlag übernehmen", "Use suggestion")}</option>
            {colleagues.size > 0 && (
              <optgroup label={t("Vertretung, wo es geht", "Handed to, where possible")}>
                {[...colleagues].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </optgroup>
            )}
            <option value="">{t("Noch nichts ändern", "Don’t change anything yet")}</option>
            <option value={CANCEL}>{t("Allen Kunden absagen", "Cancel all customers")}</option>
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
            <SubmitButton disabled={!blocking} busy={t("Einen Moment…", "One moment…")}>{block ? t("Zeitraum sperren", "Block period") : t("Termine übergeben", "Hand over appointments")}</SubmitButton>
          )}
        </SaveBar>
      )}
      {asking && (
        <Dialog dialog={dialog} title={`${what}?`} onClose={() => setAsking(false)}>
          <p className="mt-2 text-sm text-soft">
            {handed > 0 && t("Die Kunden bekommen eine E-Mail mit der neuen Ansprechperson, die Zeiten bleiben gleich. ", "The customers will receive an email with the new contact person. The times stay the same. ")}
            {cancelled > 0 && t(`${cancelled === 1 && !handed ? "Der Kunde bekommt" : "Wem du absagst, der bekommt"} eine E-Mail mit einem Link für eine neue Buchung. Eine Absage lässt sich nicht zurücknehmen.`, `${cancelled === 1 && !handed ? "The customer" : "Anyone you cancel on"} will receive an email with a link to make a new booking. A cancellation can’t be undone.`)}
          </p>
          {handed > 0 && <Message name="note" label={t("Nachricht an die Vertretung", "Message to whoever takes over")} />}
          {cancelled > 0 && <Message name="reason" label={t("Nachricht an Kunden, denen du absagst", "Message to customers whose appointments you cancel")} />}
          <div className="mt-6 flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => dialog.current?.close()}>{t("Abbrechen", "Cancel")}</button>
            <SubmitButton className={handed ? "btn" : "btn-danger"} busy={t("Einen Moment…", "One moment…")}>{!cancelled ? t("Übergeben", "Hand over") : !handed ? t("Absagen", "Cancel appointments") : t("Übergeben und absagen", "Hand over and cancel")}</SubmitButton>
          </div>
        </Dialog>
      )}
    </ActionForm>
  );
}

function Message({ name, label }: { name: string; label: string }) {
  const t = useT();
  return (
    <label className="mt-4 block">
      <span className="label">{label} <span className="font-normal text-muted">{t("(optional)", "(optional)")}</span></span>
      <textarea className="input" name={name} rows={3} maxLength={500} />
    </label>
  );
}

function ChoiceFor({ appointment: c, value, onChange }: { appointment: Shown; value: string; onChange: (to: string) => void }) {
  const t = useT();
  const [able, unable] = [true, false].map((yes) => c.options.filter((o) => o.able === yes));
  const picked = able.find((o) => o.id === value);
  const nobody = able.length ? t("Kein Vorschlag, denn regulär hat da niemand Zeit.", "No suggestion, as no one is regularly available then.") : t("Zu dieser Zeit kann niemand übernehmen.", "No one can take over at this time.");
  const hint = t(picked?.note) ?? c.note ?? (c.options.length > 0 && !c.proposal ? nobody : undefined);
  return (
    <div>
      <Select name={FIELD + c.key} value={value} onChange={(e) => onChange(e.target.value)} aria-label={t(`${c.time}, ${c.who}: Was soll passieren?`, `${c.time}, ${c.who}: What should happen?`)}>
        <option value="">{t("Noch nichts ändern", "Don’t change anything yet")}</option>
        {able.length > 0 && (
          <optgroup label={t("Übergeben an", "Hand over to")}>
            {able.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </optgroup>
        )}
        <option value={CANCEL}>{t("Dem Kunden absagen", "Cancel with the customer")}</option>
        {unable.length > 0 && (
          <optgroup label={t("Können nicht", "Not available")}>
            {unable.map((o) => <option key={o.id} value={o.id} disabled>{o.name}: {t(o.note)}</option>)}
          </optgroup>
        )}
      </Select>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}
