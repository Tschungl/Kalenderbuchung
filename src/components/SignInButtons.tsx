import { googleEnabled, microsoftEnabled, signIn } from "@/auth";

/** Login-Buttons für Google und Microsoft 365 / Outlook, je nachdem, was eingerichtet ist */
export function SignInButtons({ redirectTo, suffix = "anmelden" }: { redirectTo: string; suffix?: string }) {
  if (!googleEnabled && !microsoftEnabled) {
    return (
      <p className="rounded-lg bg-warn-wash p-3 text-sm text-warn">
        Auf diesem Server ist noch keine Anmeldung eingerichtet. Es fehlen die Zugangsdaten von Google oder Microsoft.
      </p>
    );
  }
  return (
    <div className="space-y-2">
      {googleEnabled && (
        <form
          action={async () => {
            "use server";
            await signIn("google", { redirectTo });
          }}
        >
          <button className="btn w-full" aria-describedby="google-hinweis">Mit Google {suffix}</button>
          <p id="google-hinweis" className="hint mb-3">Google fragt danach, was die App darf. Setze dort alle Häkchen zum Kalender, sonst kann dich niemand buchen.</p>
        </form>
      )}
      {microsoftEnabled && (
        <form
          action={async () => {
            "use server";
            await signIn("microsoft-entra-id", { redirectTo });
          }}
        >
          <button className={`${googleEnabled ? "btn-secondary" : "btn"} w-full`}>Mit Microsoft 365 / Outlook {suffix}</button>
        </form>
      )}
    </div>
  );
}
