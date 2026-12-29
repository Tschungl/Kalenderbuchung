import { DomainSettings } from "@/components/DomainSettings";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { Section } from "@/components/ui/Section";
import { appUrl } from "@/lib/appUrl";
import { canManage, requireMember } from "@/lib/session";
import { createOrganization, updateOrganization } from "../team/actions";
import { saveLegalLinks, saveReminders } from "./actions";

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
  const { org, membership } = await requireMember();
  const manager = canManage(membership.role);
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
              <label className="label" htmlFor="slug">Adresse der Buchungsseite</label>
              <div className="flex flex-wrap items-center gap-x-1 gap-y-2 text-sm text-muted">
                <span className="[overflow-wrap:anywhere]">{appUrl().replace(/^https?:\/\//, "")}/</span>
                <input className="input min-w-40 flex-1" id="slug" name="slug" defaultValue={org.slug} minLength={2} maxLength={40} required />
              </div>
              <p className="hint">Wenn du die Adresse änderst, funktionieren schon verschickte Links nicht mehr.</p>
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

      <Section title="Pflichtangaben" text="Stehen unten auf allen Buchungsseiten. In Deutschland sind ein Impressum und Hinweise zum Datenschutz vorgeschrieben.">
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
            {manager && <SubmitButton busy="Wird gespeichert…">Speichern</SubmitButton>}
          </fieldset>
        </ActionForm>
      </Section>

      <DomainSettings customDomain={org.customDomain} domainToken={org.domainToken} domainVerifiedAt={org.domainVerifiedAt} manager={manager} />

      <Section title="Weitere Organisation" text="Für eine zweite Firma mit eigener Buchungsseite, eigenem Team und eigener Gestaltung.">
        <ActionForm action={createOrganization} className="flex flex-wrap items-end gap-3">
          <div className="min-w-56 flex-1">
            <label className="label" htmlFor="newOrg">Name</label>
            <input className="input" id="newOrg" name="name" placeholder="z.B. Zweitfirma GmbH" maxLength={120} required />
          </div>
          <SubmitButton className="btn-secondary">Anlegen</SubmitButton>
        </ActionForm>
      </Section>
    </div>
  );
}
