import { DeleteAccount } from "@/components/dashboard/DeleteAccount";
import { InstallApp } from "@/components/dashboard/InstallApp";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { Section } from "@/components/ui/Section";
import { WarmLink } from "@/components/ui/WarmLink";
import { db } from "@/lib/db";
import { requireMember } from "@/lib/session";
import { saveName, signOutElsewhere } from "./actions";

export const metadata = { title: "Mein Konto" };

export default async function AccountPage() {
  const { user } = await requireMember();
  const devices = await db.session.count({ where: { userId: user.id, expires: { gt: new Date() } } });
  return (
    <div className="space-y-8">
      <h1 className="page-title">Mein Konto</h1>

      <Section title="Profil" text="So sehen dich Kunden auf der Buchungsseite und in Mails.">
        <ActionForm action={saveName} className="space-y-5">
          <div>
            <label className="label" htmlFor="name">Name</label>
            <input className="input" id="name" name="name" defaultValue={user.name ?? ""} autoComplete="name" maxLength={120} required />
          </div>
          <div>
            <p className="label">E-Mail</p>
            <p className="text-sm text-soft [overflow-wrap:anywhere]">{user.email}</p>
            <p className="hint">
              Womit du dich anmelden kannst, steht bei deinen <WarmLink href="/dashboard/availability#kalender" className="link">Kalendern</WarmLink>.
            </p>
          </div>
          <SubmitButton busy="Wird gespeichert…">Speichern</SubmitButton>
        </ActionForm>
      </Section>

      <div className="browser-only">
        <Section id="app" title="Als App" text="Das Dashboard gibt es auch als App, mit eigenem Symbol auf dem Startbildschirm und ohne Adressleiste.">
          <InstallApp />
        </Section>
      </div>

      <Section title="Angemeldete Geräte" text="Ein fremdes oder verlorenes Gerät? Melde es hier ab.">
        <p className="text-sm">{devices > 1 ? `Du bist auf ${devices} Geräten oder in mehreren Browsern angemeldet.` : "Du bist nur hier angemeldet."}</p>
        {devices > 1 && (
          <ActionForm action={signOutElsewhere}>
            <SubmitButton className="btn-secondary" busy="Wird abgemeldet…">Alle anderen abmelden</SubmitButton>
          </ActionForm>
        )}
      </Section>

      <Section title="Zugang löschen" text="Wenn du die App nicht mehr benutzen willst.">
        <DeleteAccount user={user} />
      </Section>
    </div>
  );
}
