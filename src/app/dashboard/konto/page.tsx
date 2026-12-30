import { DeleteAccount } from "@/components/dashboard/DeleteAccount";
import { InstallApp } from "@/components/dashboard/InstallApp";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { Section } from "@/components/ui/Section";
import { WarmLink } from "@/components/ui/WarmLink";
import { db } from "@/lib/db";
import { requireMember } from "@/lib/session";
import { getT, pageTitle } from "@/lib/teamLanguage";
import { saveLanguage, saveName, signOutElsewhere } from "./actions";

export const generateMetadata = pageTitle("Mein Konto", "My account");

export default async function AccountPage() {
  const t = await getT();
  const { user } = await requireMember();
  const devices = await db.session.count({ where: { userId: user.id, expires: { gt: new Date() } } });
  return (
    <div className="space-y-8">
      <h1 className="page-title">{t("Mein Konto", "My account")}</h1>

      <Section title={t("Profil", "Profile")} text={t("So sehen dich Kunden auf der Buchungsseite und in Mails.", "This is how customers see you on the booking page and in emails.")}>
        <ActionForm action={saveName} className="space-y-5">
          <div>
            <label className="label" htmlFor="name">{t("Name", "Name")}</label>
            <input className="input" id="name" name="name" defaultValue={user.name ?? ""} autoComplete="name" maxLength={120} required />
          </div>
          <div>
            <p className="label">{t("E-Mail", "Email")}</p>
            <p className="text-sm text-soft [overflow-wrap:anywhere]">{user.email}</p>
            <p className="hint">
              {t("Womit du dich anmelden kannst, steht bei deinen ", "The accounts you can sign in with are listed with your ")}<WarmLink href="/dashboard/availability#kalender" className="link">{t("Kalendern", "calendars")}</WarmLink>.
            </p>
          </div>
          <SubmitButton busy={t("Wird gespeichert…", "Saving…")}>{t("Speichern", "Save")}</SubmitButton>
        </ActionForm>
      </Section>

      <Section id="sprache" title={t("Sprache", "Language")} text={t("Für dein Dashboard und die Mails an dich. Andere im Team und deine Kunden behalten ihre Sprache.", "For your dashboard and the emails sent to you. Others in the team and your customers keep their language.")}>
        <ActionForm action={saveLanguage} className="space-y-5">
          <fieldset className="grid gap-2 sm:grid-cols-2">
            <legend className="sr-only">{t("Sprache", "Language")}</legend>
            {/* Beide in der eigenen Sprache, damit man zurückfindet */}
            {([["de", "Deutsch"], ["en", "English"]] as const).map(([lang, label]) => (
              <label key={lang} lang={lang} className="choice items-center">
                <input type="radio" name="language" value={lang} defaultChecked={t.lang === lang} />
                <span className="font-semibold">{label}</span>
              </label>
            ))}
          </fieldset>
          <SubmitButton busy={t("Wird gespeichert…", "Saving…")}>{t("Speichern", "Save")}</SubmitButton>
        </ActionForm>
      </Section>

      <div className="browser-only">
        <Section id="app" title={t("Als App", "As an app")} text={t("Das Dashboard gibt es auch als App, mit eigenem Symbol auf dem Startbildschirm und ohne Adressleiste.", "The dashboard is also available as an app, with its own icon on the home screen and no address bar.")}>
          <InstallApp />
        </Section>
      </div>

      <Section title={t("Angemeldete Geräte", "Signed-in devices")} text={t("Ein fremdes oder verlorenes Gerät? Melde es hier ab.", "An unknown or lost device? Sign it out here.")}>
        <p className="text-sm">{devices > 1 ? t(`Du bist auf ${devices} Geräten oder in mehreren Browsern angemeldet.`, `You are signed in on ${devices} devices or in several browsers.`) : t("Du bist nur hier angemeldet.", "You are only signed in here.")}</p>
        {devices > 1 && (
          <ActionForm action={signOutElsewhere}>
            <SubmitButton className="btn-secondary" busy={t("Wird abgemeldet…", "Signing out…")}>{t("Alle anderen abmelden", "Sign out all others")}</SubmitButton>
          </ActionForm>
        )}
      </Section>

      <Section title={t("Zugang löschen", "Delete account")} text={t("Wenn du die App nicht mehr benutzen willst.", "If you no longer want to use the app.")}>
        <DeleteAccount user={user} />
      </Section>
    </div>
  );
}
