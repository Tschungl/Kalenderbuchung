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
import { RETENTION_MONTHS } from "@/lib/retention";
import { canManage, requireMember } from "@/lib/session";
import { maySignUp } from "@/lib/signup";
import { ownCompany } from "@/lib/subject";
import { createOrganization, updateOrganization } from "../team/actions";
import { deleteOwnOrganization, saveDataPolicy, saveLegalLinks, saveReminders } from "./actions";

export const metadata = { title: "Einstellungen" };

const REMINDERS = {
  10080: "7 Tage",
  2880: "2 Tage",
  1440: "1 Tag",
  240: "4 Stunden",
  120: "2 Stunden",
  60: "1 Stunde",
  30: "30 Minuten",
  15: "15 Minuten",
};

export default async function SettingsPage() {
  const { org, user, membership } = await requireMember();
  const manager = canManage(membership.role);
  const upcoming = membership.role === "OWNER" ? await countUpcoming(org.id) : 0;
  return (
    <div className="space-y-8">
      <div>
        <h1 className="page-title">Einstellungen</h1>
        {!manager && <p className="mt-2 text-soft">Nur Inhaber und Admins können hier etwas ändern.</p>}
      </div>

      <Section title="Organisation" text="Name und Adresse sehen alle, die bei euch buchen.">
        <ActionForm action={updateOrganization}>
          <fieldset disabled={!manager} className="mb-3 space-y-5">
            <div>
              <label className="label" htmlFor="name">Name</label>
              <input className="input" id="name" name="name" defaultValue={org.name} maxLength={120} required />
            </div>
            <div>
              <label className="label" htmlFor="companyName">Firma im Betreff von Terminen <span className="font-normal text-muted">(optional)</span></label>
              <input className="input" id="companyName" name="companyName" defaultValue={org.companyName ?? ""} placeholder={org.name} maxLength={120} aria-describedby="companyName-hint" />
              <p className="hint" id="companyName-hint">
                So steht sie im Kalender, zum Beispiel „Beratung: {ownCompany(org)} und Musterfirma (Kim Muster) (DE)“. Am Ende steht die Sprache, in der gebucht wurde. Ohne Angabe gilt der Name oben.
              </p>
            </div>
            <div>
              <label className="label" htmlFor="slug">Adresse der Buchungsseite</label>
              <div className="flex flex-wrap items-center gap-x-1 gap-y-2 text-sm text-muted">
                <span className="[overflow-wrap:anywhere]">{appUrl().replace(/^https?:\/\//, "")}/</span>
                <input className="input min-w-40 flex-1" id="slug" name="slug" defaultValue={org.slug} minLength={2} maxLength={40} required />
              </div>
              <p className="hint">Links mit einer früheren Adresse führen weiter hierher.</p>
            </div>
            {manager && <SubmitButton busy="Wird gespeichert…">Speichern</SubmitButton>}
          </fieldset>
        </ActionForm>
      </Section>

      <Section title="Erinnerungen" text="E-Mails vor dem Termin an Kunden, Gäste und Gastgeber.">
        <ActionForm action={saveReminders}>
          <fieldset disabled={!manager} className="mb-3">
            <legend className="label">Wie lange vorher?</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {Object.entries(REMINDERS).map(([minutes, label]) => (
                <label key={minutes} className="choice items-center px-3 py-2">
                  <input type="checkbox" name="reminder" value={minutes} defaultChecked={org.reminderOffsetsMin.includes(Number(minutes))} />
                  <span className="font-medium">{label}</span>
                </label>
              ))}
            </div>
            <p className="hint">Ohne Auswahl werden keine Erinnerungen verschickt.</p>
            {manager && <SubmitButton className="btn mt-5" busy="Wird gespeichert…">Speichern</SubmitButton>}
          </fieldset>
        </ActionForm>
      </Section>

      <Section title="Pflichtangaben" text="Die Links stehen unten auf allen Buchungsseiten und in E-Mails an Kunden. In Deutschland sind ein Impressum und Hinweise zum Datenschutz vorgeschrieben.">
        <ActionForm action={saveLegalLinks}>
          <fieldset disabled={!manager} className="mb-3 space-y-5">
            <div>
              <label className="label" htmlFor="imprintUrl">Link zum Impressum</label>
              <input className="input" type="url" id="imprintUrl" name="imprintUrl" defaultValue={org.imprintUrl ?? ""} placeholder="https://www.firma.de/impressum" maxLength={500} />
            </div>
            <div>
              <label className="label" htmlFor="privacyUrl">Link zur Datenschutzerklärung</label>
              <input className="input" type="url" id="privacyUrl" name="privacyUrl" defaultValue={org.privacyUrl ?? ""} placeholder="https://www.firma.de/datenschutz" maxLength={500} />
            </div>
            <div>
              <label className="label" htmlFor="mailFooter">Angaben unter E-Mails an Kunden</label>
              <textarea className="input" id="mailFooter" name="mailFooter" rows={4} defaultValue={org.mailFooter ?? ""} placeholder={"Firma GmbH, Hauptstr. 1, 10115 Berlin\nAmtsgericht Charlottenburg, HRB 12345\nGeschäftsführung: Vorname Nachname"} maxLength={1000} aria-describedby="mailFooter-hint" />
              <p className="hint" id="mailFooter-hint">
                Wer im Handelsregister steht, muss in geschäftlichen E-Mails dasselbe angeben wie auf Briefpapier, eine GmbH zum Beispiel
                Rechtsform, Sitz, Registergericht, Registernummer und alle Geschäftsführer.
              </p>
            </div>
            {manager && <SubmitButton busy="Wird gespeichert…">Speichern</SubmitButton>}
          </fieldset>
        </ActionForm>
      </Section>

      <Section id="datenschutz" title="Kundendaten" text={<>Einzelne Personen findest und löschst du unter <WarmLink href="/dashboard/kunden" className="link">Kunden</WarmLink>.</>}>
        <ActionForm action={saveDataPolicy}>
          <fieldset disabled={!manager} className="mb-3 space-y-5">
            <div>
              <label className="label" htmlFor="retention">Nach einem Termin automatisch löschen</label>
              <Select id="retention" name="retention" defaultValue={org.retentionMonths ?? ""} className="max-w-60">
                <option value="">Nie</option>
                {Object.entries(RETENTION_MONTHS).map(([months, label]) => <option key={months} value={months}>{label}</option>)}
              </Select>
              <p className="hint">
                Gelöscht werden Name, E-Mail-Adresse, Nachrichten und Antworten. Die Termine selbst bleiben für die Statistik. Musst du sie
                länger nachweisen, lade sie vorher unter Buchungen als Tabelle herunter.
              </p>
            </div>
            <Switch name="ownOnly" label="Mitglieder sehen nur ihre eigenen Termine und Kunden" hint="Inhaber und Admins sehen immer alle." defaultChecked={!org.membersSeeAll} />
            {manager && <SubmitButton busy="Wird gespeichert…">Speichern</SubmitButton>}
          </fieldset>
        </ActionForm>
      </Section>

      <DomainSettings customDomain={org.customDomain} domainToken={org.domainToken} domainVerifiedAt={org.domainVerifiedAt} manager={manager} />

      {manager && (
        <Section id="protokoll" title="Protokoll" text="Wer im Team was geändert hat. Hilft, wenn plötzlich etwas anders ist.">
          <WarmLink href="/dashboard/protokoll" className="btn-secondary">
            <Icon name="clock" className="h-4 w-4" />
            Protokoll ansehen
          </WarmLink>
        </Section>
      )}

      {maySignUp(user) && (
        <Section title="Weitere Organisation" text="Für eine zweite Firma mit eigener Buchungsseite, eigenem Team und eigener Gestaltung.">
          <ActionForm action={createOrganization} className="flex flex-wrap items-end gap-3">
            <div className="min-w-56 flex-1">
              <label className="label" htmlFor="newOrg">Name</label>
              <input className="input" id="newOrg" name="name" placeholder="z.B. Zweitfirma GmbH" maxLength={120} required />
            </div>
            <SubmitButton className="btn-secondary">Anlegen</SubmitButton>
          </ActionForm>
        </Section>
      )}

      {membership.role === "OWNER" && (
        <Section title="Organisation löschen" text="Mit Buchungsseite, Team, Meeting-Typen und allen Buchungen.">
          <ConfirmButton
            action={deleteOwnOrganization}
            label="Organisation löschen"
            icon="trash"
            title={`${org.name} endgültig löschen?`}
            text={`Buchungsseite, Meeting-Typen, Buchungen und Kundendaten verschwinden für das ganze Team. ${upcoming > 0 ? `${upcoming === 1 ? "Ein kommender Termin bleibt" : `${upcoming} kommende Termine bleiben`} in euren Kalendern stehen, Kunden können dort aber nichts mehr über die App ändern und bekommen keine Erinnerung.` : ""} Das lässt sich nicht rückgängig machen.`}
            confirmLabel="Endgültig löschen"
          >
            <label className="label mt-4" htmlFor="org-loeschen">Zur Bestätigung den Namen: {org.name}</label>
            <input className="input" id="org-loeschen" name="confirm" autoComplete="off" required />
          </ConfirmButton>
        </Section>
      )}
    </div>
  );
}
