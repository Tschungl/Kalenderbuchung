import { useState } from "react";
import { useT } from "@/components/TeamLanguage";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import { FOLLOW_UP_DELAYS, type FollowUp } from "@/lib/followUp";
import { pageTexts } from "@/lib/texts/page";
import { voiceOf } from "@/lib/texts/voice";

/** Hinweise und Weiterleitung nach der Buchung */
export function AfterBookingFields({ customerNote, redirectUrl }: { customerNote: string | null; redirectUrl: string | null }) {
  const t = useT();
  return (
    <>
      <div>
        <label className="label" htmlFor="customerNote">{t("Hinweise zum Termin ", "Notes on the appointment ")}<span className="font-normal text-muted">{t("(optional)", "(optional)")}</span></label>
        <textarea
          className="input"
          id="customerNote"
          name="customerNote"
          rows={3}
          maxLength={2000}
          defaultValue={customerNote ?? ""}
          placeholder={t("z.B. Der Eingang ist im Hof. Parkplätze gibt es in der Tiefgarage nebenan.", "e.g. The entrance is in the courtyard. You can park in the underground car park next door.")}
        />
        <p className="hint">{t("Steht erst nach der Buchung auf der Seite, in Bestätigung und Erinnerung und im Kalendereintrag.", "Only shown after booking: on the page, in the confirmation and reminder, and in the calendar entry.")}</p>
      </div>
      <div>
        <label className="label" htmlFor="redirectUrl">{t("Danach weiterleiten ", "Then redirect to ")}<span className="font-normal text-muted">{t("(optional)", "(optional)")}</span></label>
        <input className="input" id="redirectUrl" name="redirectUrl" type="url" maxLength={500} defaultValue={redirectUrl ?? ""} placeholder="https://www.firma.de/danke" />
        <p className="hint">{t("Nach der Buchung geht es auf dieser Seite weiter, zum Beispiel mit einem Dank. Angaben des Kunden geben wir dabei nicht weiter.", "After booking, customers continue on this page, for example a thank-you page. We don’t pass on any customer details.")}</p>
      </div>
    </>
  );
}

/** Nachricht an den Kunden nach dem Termin. Ausgeschaltet bleibt sie im Formular, damit der Text nicht verloren geht. */
export function FollowUpFields({ followUp, orgName }: { followUp: FollowUp; orgName: string }) {
  const t = useT();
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
        label={t("Nachricht nach dem Termin", "Message after the appointment")}
        hint={t("Zum Beispiel ein Dank, Unterlagen oder die Bitte um eine Bewertung. Wer nicht erschienen ist, bekommt keine.", "For example a thank-you, documents or a request for a review. No-shows don’t receive one.")}
        checked={enabled}
        onChange={(e) => setEnabled(e.target.checked)}
      />
      <div hidden={!enabled} className="space-y-5">
        <div>
          <label className="label" htmlFor="followUp_afterMin">{t("Wann", "When")}</label>
          <Select id="followUp_afterMin" name="followUp_afterMin" defaultValue={followUp.afterMin} className="sm:w-80">
            {FOLLOW_UP_DELAYS.map(({ afterMin, label }) => <option key={afterMin} value={afterMin}>{t(label)}</option>)}
          </Select>
        </div>
        <div>
          <label className="label" htmlFor="followUp_subject">{t("Betreff", "Subject")}</label>
          <input className="input" id="followUp_subject" name="followUp_subject" maxLength={150} required={enabled} defaultValue={followUp.subject} placeholder={t("z.B. Danke für das Gespräch", "e.g. Thank you for the meeting")} />
        </div>
        <div>
          <label className="label" htmlFor="followUp_text">{t("Text", "Text")}</label>
          <textarea className="input" id="followUp_text" name="followUp_text" rows={6} maxLength={3000} required={enabled} defaultValue={followUp.text} />
          <p className="hint">{t("Die Anrede mit dem Namen steht schon darüber. Antworten kommen beim Gastgeber an.", "The greeting with the name is already added above it. Replies go to the host.")}</p>
        </div>
        <fieldset>
          <legend className="label">{t("Knopf unter dem Text ", "Button below the text ")}<span className="font-normal text-muted">{t("(optional)", "(optional)")}</span></legend>
          <div className="grid gap-2 sm:grid-cols-2">
            <input
              className="input" name="followUp_linkLabel" aria-label={t("Beschriftung des Knopfs", "Button label")} placeholder={t("z.B. Bewertung schreiben", "e.g. Write a review")} maxLength={60}
              required={withLink} value={link.label} onChange={(e) => setLink({ ...link, label: e.target.value })}
            />
            <input
              className="input" name="followUp_linkUrl" type={enabled ? "url" : "text"} aria-label={t("Link hinter dem Knopf", "Link behind the button")} placeholder="https://…" maxLength={500}
              required={withLink} value={link.url} onChange={(e) => setLink({ ...link, url: e.target.value })}
            />
          </div>
        </fieldset>
        <fieldset>
          <legend className="label">{t("Wer bekommt sie?", "Who receives it?")}</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {recipients("asked", t("Nur wer zustimmt", "Only those who agree"), t("Beim Buchen gibt es dafür ein Kästchen, das nicht vorausgewählt ist.", "There is a checkbox for this when booking, which is not preselected."), followUp.askFirst)}
            {recipients("all", t("Alle Kunden", "All customers"), t("Nur für Nachrichten, die zum Termin gehören, z.B. Unterlagen.", "Only for messages that belong to the appointment, e.g. documents."), !followUp.askFirst)}
          </div>
          <p className="hint">{t("Für Werbung ist in Deutschland eine Zustimmung nötig, auch für die Bitte um eine Bewertung. Neben dem Kästchen steht: „", "In Germany, advertising requires consent, and so does asking for a review. Next to the checkbox it says: “")}{pageTexts(voiceOf(t.language, "SIE")).followUpConsent(orgName)}{t("“", "”")}</p>
        </fieldset>
      </div>
    </>
  );
}
