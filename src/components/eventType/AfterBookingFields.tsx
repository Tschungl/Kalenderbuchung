import { useState } from "react";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import { FOLLOW_UP_DELAYS, type FollowUp } from "@/lib/followUp";
import { pageTexts } from "@/lib/texts/page";

/** Hinweise und Weiterleitung nach der Buchung */
export function AfterBookingFields({ customerNote, redirectUrl }: { customerNote: string | null; redirectUrl: string | null }) {
  return (
    <>
      <div>
        <label className="label" htmlFor="customerNote">Hinweise zum Termin <span className="font-normal text-muted">(optional)</span></label>
        <textarea
          className="input"
          id="customerNote"
          name="customerNote"
          rows={3}
          maxLength={2000}
          defaultValue={customerNote ?? ""}
          placeholder="z.B. Der Eingang ist im Hof. Parkplätze gibt es in der Tiefgarage nebenan."
        />
        <p className="hint">Steht erst nach der Buchung auf der Seite, in Bestätigung und Erinnerung und im Kalendereintrag.</p>
      </div>
      <div>
        <label className="label" htmlFor="redirectUrl">Danach weiterleiten <span className="font-normal text-muted">(optional)</span></label>
        <input className="input" id="redirectUrl" name="redirectUrl" type="url" maxLength={500} defaultValue={redirectUrl ?? ""} placeholder="https://www.firma.de/danke" />
        <p className="hint">Nach der Buchung geht es auf dieser Seite weiter, zum Beispiel mit einem Dank. Angaben des Kunden geben wir dabei nicht weiter.</p>
      </div>
    </>
  );
}

/** Nachricht an den Kunden nach dem Termin. Ausgeschaltet bleibt sie im Formular, damit der Text nicht verloren geht. */
export function FollowUpFields({ followUp, orgName }: { followUp: FollowUp; orgName: string }) {
  const [enabled, setEnabled] = useState(followUp.enabled);
  const [link, setLink] = useState({ label: followUp.linkLabel, url: followUp.linkUrl });
  const withLink = enabled && !!(link.label.trim() || link.url.trim());
  const recipients = (value: string, label: string, hint: string, checked: boolean) => (
    <label className="choice">
      <input type="radio" name="followUp_to" value={value} defaultChecked={checked} className="mt-0.5" />
      <span>
        <span className="block font-semibold">{label}</span>
        <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted">{hint}</span>
      </span>
    </label>
  );
  return (
    <>
      <Switch
        name="followUp_enabled"
        label="Nachricht nach dem Termin"
        hint="Zum Beispiel ein Dank, Unterlagen oder die Bitte um eine Bewertung. Wer nicht erschienen ist, bekommt keine."
        checked={enabled}
        onChange={(e) => setEnabled(e.target.checked)}
      />
      <div hidden={!enabled} className="space-y-5">
        <div>
          <label className="label" htmlFor="followUp_afterMin">Wann</label>
          <Select id="followUp_afterMin" name="followUp_afterMin" defaultValue={followUp.afterMin} className="sm:w-80">
            {FOLLOW_UP_DELAYS.map(({ afterMin, label }) => <option key={afterMin} value={afterMin}>{label}</option>)}
          </Select>
        </div>
        <div>
          <label className="label" htmlFor="followUp_subject">Betreff</label>
          <input className="input" id="followUp_subject" name="followUp_subject" maxLength={150} required={enabled} defaultValue={followUp.subject} placeholder="z.B. Danke für das Gespräch" />
        </div>
        <div>
          <label className="label" htmlFor="followUp_text">Text</label>
          <textarea className="input" id="followUp_text" name="followUp_text" rows={6} maxLength={3000} required={enabled} defaultValue={followUp.text} />
          <p className="hint">Die Anrede mit dem Namen steht schon darüber. Antworten kommen beim Gastgeber an.</p>
        </div>
        <fieldset>
          <legend className="label">Knopf unter dem Text <span className="font-normal text-muted">(optional)</span></legend>
          <div className="grid gap-2 sm:grid-cols-2">
            <input
              className="input" name="followUp_linkLabel" aria-label="Beschriftung des Knopfs" placeholder="z.B. Bewertung schreiben" maxLength={60}
              required={withLink} value={link.label} onChange={(e) => setLink({ ...link, label: e.target.value })}
            />
            <input
              className="input" name="followUp_linkUrl" type={enabled ? "url" : "text"} aria-label="Link hinter dem Knopf" placeholder="https://…" maxLength={500}
              required={withLink} value={link.url} onChange={(e) => setLink({ ...link, url: e.target.value })}
            />
          </div>
        </fieldset>
        <fieldset>
          <legend className="label">Wer bekommt sie?</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {recipients("asked", "Nur wer zustimmt", "Beim Buchen gibt es dafür ein Kästchen, das nicht vorausgewählt ist.", followUp.askFirst)}
            {recipients("all", "Alle Kunden", "Nur für Nachrichten, die zum Termin gehören, z.B. Unterlagen.", !followUp.askFirst)}
          </div>
          <p className="hint">Für Werbung ist in Deutschland eine Zustimmung nötig, auch für die Bitte um eine Bewertung. Neben dem Kästchen steht: „{pageTexts("SIE").followUpConsent(orgName)}“</p>
        </fieldset>
      </div>
    </>
  );
}
