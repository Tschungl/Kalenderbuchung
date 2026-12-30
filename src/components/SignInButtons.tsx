import { googleEnabled, microsoftEnabled, signIn } from "@/auth";
import { rememberLanguage } from "@/lib/signUpLanguage";
import type { T } from "@/lib/texts/team";

/** Login-Buttons für Google und Microsoft 365 / Outlook, je nachdem, was eingerichtet ist */
export function SignInButtons({ t, redirectTo, joining }: { t: T; redirectTo: string; /** Tritt mit der Anmeldung einem Team bei */ joining?: boolean }) {
  const label = (provider: string) => (joining ? t(`Mit ${provider} anmelden und beitreten`, `Sign in with ${provider} and join`) : t(`Mit ${provider} anmelden`, `Sign in with ${provider}`));
  if (!googleEnabled && !microsoftEnabled) {
    return (
      <p className="rounded-lg bg-warn-wash p-3 text-sm text-warn">
        {t("Auf diesem Server ist noch keine Anmeldung eingerichtet. Es fehlen die Zugangsdaten von Google oder Microsoft.", "Sign-in has not been set up on this server yet. The Google or Microsoft credentials are missing.")}
      </p>
    );
  }
  const { language } = t;
  return (
    <div className="space-y-2">
      {googleEnabled && (
        <form
          action={async () => {
            "use server";
            await rememberLanguage(language);
            await signIn("google", { redirectTo });
          }}
        >
          <button className="btn w-full" aria-describedby="google-hinweis">{label("Google")}</button>
          <p id="google-hinweis" className="hint mb-3">{t("Google fragt danach, was die App darf. Setze dort alle Häkchen zum Kalender, sonst kann dich niemand buchen.", "Google will ask what the app may do. Tick all the calendar boxes there, otherwise no one can book you.")}</p>
        </form>
      )}
      {microsoftEnabled && (
        <form
          action={async () => {
            "use server";
            await rememberLanguage(language);
            await signIn("microsoft-entra-id", { redirectTo });
          }}
        >
          <button className={`${googleEnabled ? "btn-secondary" : "btn"} w-full`}>{label("Microsoft 365 / Outlook")}</button>
        </form>
      )}
    </div>
  );
}
