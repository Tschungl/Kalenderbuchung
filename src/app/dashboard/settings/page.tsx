import { DomainSettings } from "@/components/DomainSettings";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { Icon } from "@/components/ui/Icon";
import { Section } from "@/components/ui/Section";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import { WarmLink } from "@/components/ui/WarmLink";
import { appUrl } from "@/lib/appUrl";
import { countUpcoming } from "@/lib/closing";
import { OPEN_LIMITS } from "@/lib/customerLimit";
import { RETENTION_MONTHS } from "@/lib/retention";
import { canManage, requireMember } from "@/lib/session";
import { maySignUp } from "@/lib/signup";
import { ownCompany } from "@/lib/subject";
import { getT, pageTitle } from "@/lib/teamLanguage";
import { both } from "@/lib/texts/team";
import { createOrganization, updateOrganization } from "../team/actions";
import { deleteOwnOrganization, saveBookingLimit, saveDataPolicy, saveLegalLinks, saveReminders } from "./actions";

export const generateMetadata = pageTitle("Einstellungen", "Settings");

const REMINDERS = {
  10080: both("7 Tage", "7 days"),
  2880: both("2 Tage", "2 days"),
  1440: both("1 Tag", "1 day"),
  240: both("4 Stunden", "4 hours"),
  120: both("2 Stunden", "2 hours"),
  60: both("1 Stunde", "1 hour"),
  30: both("30 Minuten", "30 minutes"),
  15: both("15 Minuten", "15 minutes"),
};

export default async function SettingsPage() {
  const t = await getT();
  const { org, user, membership } = await requireMember();
  const manager = canManage(membership.role);
  const upcoming = membership.role === "OWNER" ? await countUpcoming(org.id) : 0;
  return (
    <div className="space-y-8">
      <div>
        <h1 className="page-title">{t("Einstellungen", "Settings")}</h1>
        {!manager && <p className="mt-2 text-soft">{t("Nur Inhaber und Admins können hier etwas ändern.", "Only owners and admins can change anything here.")}</p>}
      </div>

      <Section title={t("Organisation", "Organisation")} text={t("Name und Adresse sehen alle, die bei euch buchen.", "Everyone who books with you sees the name and address.")}>
        <ActionForm action={updateOrganization}>
          <fieldset disabled={!manager} className="mb-3 space-y-5">
            <div>
              <label className="label" htmlFor="name">{t("Name", "Name")}</label>
              <input className="input" id="name" name="name" defaultValue={org.name} maxLength={120} required />
            </div>
            <div>
              <label className="label" htmlFor="companyName">{t("Firma im Betreff von Terminen", "Company in the subject of appointments")} <span className="font-normal text-muted">(optional)</span></label>
              <input className="input" id="companyName" name="companyName" defaultValue={org.companyName ?? ""} placeholder={org.name} maxLength={120} aria-describedby="companyName-hint" />
              <p className="hint" id="companyName-hint">
                {t(
                  `So steht sie im Kalender, zum Beispiel „Beratung: ${ownCompany(org)} und Musterfirma (Kim Muster) (DE)“. Am Ende steht die Sprache, in der gebucht wurde. Ohne Angabe gilt der Name oben.`,
                  `This is how it appears in the calendar, for example “Consultation: ${ownCompany(org)} and Example Company (Kim Example) (EN)”. The language used for booking is at the end. If left empty, the name above is used.`,
                )}
              </p>
            </div>
            <div>
              <label className="label" htmlFor="slug">{t("Adresse der Buchungsseite", "Address of the booking page")}</label>
              <div className="flex flex-wrap items-center gap-x-1 gap-y-2 text-sm text-muted">
                <span className="[overflow-wrap:anywhere]">{appUrl().replace(/^https?:\/\//, "")}/</span>
                <input className="input min-w-40 flex-1" id="slug" name="slug" defaultValue={org.slug} minLength={2} maxLength={40} required />
              </div>
              <p className="hint">{t("Links mit einer früheren Adresse führen weiter hierher.", "Links with an earlier address still lead here.")}</p>
            </div>
            {manager && <SubmitButton busy={t("Wird gespeichert…", "Saving…")}>{t("Speichern", "Save")}</SubmitButton>}
          </fieldset>
        </ActionForm>
      </Section>

      <Section title={t("Erinnerungen", "Reminders")} text={t("E-Mails vor dem Termin an Kunden, Gäste und Gastgeber.", "Emails to customers, guests and hosts before the appointment.")}>
        <ActionForm action={saveReminders}>
          <fieldset disabled={!manager} className="mb-3">
            <legend className="label">{t("Wie lange vorher?", "How long before?")}</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {Object.entries(REMINDERS).map(([minutes, label]) => (
                <label key={minutes} className="choice items-center px-3 py-2">
                  <input type="checkbox" name="reminder" value={minutes} defaultChecked={org.reminderOffsetsMin.includes(Number(minutes))} />
                  <span className="font-medium">{t(label)}</span>
                </label>
              ))}
            </div>
            <p className="hint">{t("Ohne Auswahl werden keine Erinnerungen verschickt.", "If nothing is selected, no reminders are sent.")}</p>
            {manager && <SubmitButton className="btn mt-5" busy={t("Wird gespeichert…", "Saving…")}>{t("Speichern", "Save")}</SubmitButton>}
          </fieldset>
        </ActionForm>
      </Section>

      <Section id="schutz" title={t("Schutz vor Massenbuchungen", "Protection against mass bookings")} text={t("Damit niemand deinen Kalender mit Terminen füllt. Bots hält zusätzlich eine unsichtbare Prüfung ab, dafür musst du nichts einstellen.", "So that no one fills your calendar with appointments. An invisible check also keeps bots out, with nothing for you to set up.")}>
        <ActionForm action={saveBookingLimit}>
          <fieldset disabled={!manager} className="mb-3 space-y-5">
            <div>
              <label className="label" htmlFor="maxOpen">{t("Offene Termine je E-Mail-Adresse", "Upcoming appointments per email address")}</label>
              <Select id="maxOpen" name="maxOpen" defaultValue={org.maxOpenPerCustomer ?? ""} className="max-w-60" aria-describedby="maxOpen-hint">
                {OPEN_LIMITS.map((max) => <option key={max} value={max}>{t(`Höchstens ${max}`, `${max} at most`)}</option>)}
                <option value="">{t("Ohne Obergrenze", "No limit")}</option>
              </Select>
              <p className="hint" id="maxOpen-hint">
                {t("Zählt über alle Meeting-Typen, was Kunden selbst buchen und was noch bevorsteht. Termine, die ihr im Team eintragt, sind nicht begrenzt.", "Counts upcoming appointments that customers book themselves, across all meeting types. Appointments added by your team are not limited.")}
              </p>
            </div>
            {manager && <SubmitButton busy={t("Wird gespeichert…", "Saving…")}>{t("Speichern", "Save")}</SubmitButton>}
          </fieldset>
        </ActionForm>
      </Section>

      <Section title={t("Pflichtangaben", "Legal details")} text={t("Die Links stehen unten auf allen Buchungsseiten und in E-Mails an Kunden. In Deutschland sind ein Impressum und Hinweise zum Datenschutz vorgeschrieben.", "The links appear at the bottom of all booking pages and in emails to customers. In Germany, a legal notice (Impressum) and privacy information are required by law.")}>
        <ActionForm action={saveLegalLinks}>
          <fieldset disabled={!manager} className="mb-3 space-y-5">
            <div>
              <label className="label" htmlFor="imprintUrl">{t("Link zum Impressum", "Link to the legal notice")}</label>
              <input className="input" type="url" id="imprintUrl" name="imprintUrl" defaultValue={org.imprintUrl ?? ""} placeholder={t("https://www.firma.de/impressum", "https://www.company.com/legal")} maxLength={500} />
            </div>
            <div>
              <label className="label" htmlFor="privacyUrl">{t("Link zur Datenschutzerklärung", "Link to the privacy policy")}</label>
              <input className="input" type="url" id="privacyUrl" name="privacyUrl" defaultValue={org.privacyUrl ?? ""} placeholder={t("https://www.firma.de/datenschutz", "https://www.company.com/privacy")} maxLength={500} />
            </div>
            <div>
              <label className="label" htmlFor="mailFooter">{t("Angaben unter E-Mails an Kunden", "Details at the end of emails to customers")}</label>
              <textarea className="input" id="mailFooter" name="mailFooter" rows={4} defaultValue={org.mailFooter ?? ""} placeholder={t("Firma GmbH, Hauptstr. 1, 10115 Berlin\nAmtsgericht Charlottenburg, HRB 12345\nGeschäftsführung: Vorname Nachname", "Company Ltd, 1 High Street, London\nRegistered in England and Wales, no. 01234567\nDirector: First Name Last Name")} maxLength={1000} aria-describedby="mailFooter-hint" />
              <p className="hint" id="mailFooter-hint">
                {t("Wer im Handelsregister steht, muss in geschäftlichen E-Mails dasselbe angeben wie auf Briefpapier, eine GmbH zum Beispiel Rechtsform, Sitz, Registergericht, Registernummer und alle Geschäftsführer.", "Companies in the German commercial register must give the same details in business emails as on letterhead. For a GmbH, that includes legal form, registered office, register court, registration number and all managing directors.")}
              </p>
            </div>
            {manager && <SubmitButton busy={t("Wird gespeichert…", "Saving…")}>{t("Speichern", "Save")}</SubmitButton>}
          </fieldset>
        </ActionForm>
      </Section>

      <Section id="datenschutz" title={t("Kundendaten", "Customer data")} text={<>{t("Einzelne Personen findest und löschst du unter ", "You can find and delete individual people under ")}<WarmLink href="/dashboard/kunden" className="link">{t("Kunden", "Customers")}</WarmLink>.</>}>
        <ActionForm action={saveDataPolicy}>
          <fieldset disabled={!manager} className="mb-3 space-y-5">
            <div>
              <label className="label" htmlFor="retention">{t("Nach einem Termin automatisch löschen", "Delete automatically after an appointment")}</label>
              <Select id="retention" name="retention" defaultValue={org.retentionMonths ?? ""} className="max-w-60">
                <option value="">{t("Nie", "Never")}</option>
                {Object.entries(RETENTION_MONTHS).map(([months, label]) => <option key={months} value={months}>{t(label)}</option>)}
              </Select>
              <p className="hint">
                {t("Gelöscht werden Name, E-Mail-Adresse, Nachrichten und Antworten. Die Termine selbst bleiben für die Statistik. Musst du sie länger nachweisen, lade sie vorher unter Buchungen als Tabelle herunter.", "Names, email addresses, messages and answers are deleted. The appointments themselves are kept for the statistics. If you need records for longer, download them as a table under Bookings first.")}
              </p>
            </div>
            <Switch name="ownOnly" label={t("Mitglieder sehen nur ihre eigenen Termine und Kunden", "Members only see their own appointments and customers")} hint={t("Inhaber und Admins sehen immer alle.", "Owners and admins always see everything.")} defaultChecked={!org.membersSeeAll} />
            {manager && <SubmitButton busy={t("Wird gespeichert…", "Saving…")}>{t("Speichern", "Save")}</SubmitButton>}
          </fieldset>
        </ActionForm>
      </Section>

      <DomainSettings customDomain={org.customDomain} domainToken={org.domainToken} domainVerifiedAt={org.domainVerifiedAt} manager={manager} />

      {manager && (
        <Section id="protokoll" title={t("Protokoll", "Activity log")} text={t("Wer im Team was geändert hat. Hilft, wenn plötzlich etwas anders ist.", "Who in the team changed what. Helpful when something is suddenly different.")}>
          <WarmLink href="/dashboard/protokoll" className="btn-secondary">
            <Icon name="clock" className="h-4 w-4" />
            {t("Protokoll ansehen", "View activity log")}
          </WarmLink>
        </Section>
      )}

      {maySignUp(user) && (
        <Section title={t("Weitere Organisation", "Another organisation")} text={t("Für eine zweite Firma mit eigener Buchungsseite, eigenem Team und eigener Gestaltung.", "For a second company with its own booking page, team and design.")}>
          <ActionForm action={createOrganization} className="flex flex-wrap items-end gap-3">
            <div className="min-w-56 flex-1">
              <label className="label" htmlFor="newOrg">{t("Name", "Name")}</label>
              <input className="input" id="newOrg" name="name" placeholder={t("z.B. Zweitfirma GmbH", "e.g. Second Company Ltd")} maxLength={120} required />
            </div>
            <SubmitButton className="btn-secondary">{t("Anlegen", "Create")}</SubmitButton>
          </ActionForm>
        </Section>
      )}

      {membership.role === "OWNER" && (
        <Section title={t("Organisation löschen", "Delete organisation")} text={t("Mit Buchungsseite, Team, Meeting-Typen und allen Buchungen.", "Including the booking page, team, meeting types and all bookings.")}>
          <ConfirmButton
            action={deleteOwnOrganization}
            label={t("Organisation löschen", "Delete organisation")}
            icon="trash"
            title={t(`${org.name} endgültig löschen?`, `Delete ${org.name} permanently?`)}
            text={t(`Buchungsseite, Meeting-Typen, Buchungen und Kundendaten verschwinden für das ganze Team. ${upcoming > 0 ? `${upcoming === 1 ? "Ein kommender Termin bleibt" : `${upcoming} kommende Termine bleiben`} in euren Kalendern stehen, Kunden können dort aber nichts mehr über die App ändern und bekommen keine Erinnerung.` : ""} Das lässt sich nicht rückgängig machen.`, `The booking page, meeting types, bookings and customer data will disappear for the whole team. ${upcoming > 0 ? `${upcoming === 1 ? "One upcoming appointment stays" : `${upcoming} upcoming appointments stay`} in your calendars, but customers can no longer change anything there through the app and won’t receive a reminder. ` : ""}This can’t be undone.`)}
            confirmLabel={t("Endgültig löschen", "Delete permanently")}
          >
            <label className="label mt-4" htmlFor="org-loeschen">{t("Zur Bestätigung den Namen: ", "To confirm, enter the name: ")}{org.name}</label>
            <input className="input" id="org-loeschen" name="confirm" autoComplete="off" required />
          </ConfirmButton>
        </Section>
      )}
    </div>
  );
}
