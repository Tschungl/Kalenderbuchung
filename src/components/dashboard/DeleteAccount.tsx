import { deleteOwnAccount } from "@/app/dashboard/konto/actions";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { countUpcoming, soleMemberships } from "@/lib/closing";
import { getT } from "@/lib/teamLanguage";

/** Knopf zum Löschen des eigenen Zugangs. Die Rückfrage nennt, was dabei mit verschwindet. */
export async function DeleteAccount({ user }: { user: { id: string; email: string | null } }) {
  const t = await getT();
  const { alone } = await soleMemberships(user.id);
  const upcoming = (await Promise.all(alone.map((o) => countUpcoming(o.id)))).reduce((sum, n) => sum + n, 0);
  const text = [
    t("Dein Name, deine Verfügbarkeit und die Zugriffe auf deine Kalender werden gelöscht.", "Your name, your availability and the access to your calendars will be deleted."),
    alone.length > 0 && t(`Weil sonst niemand im Team ist, verschwindet auch ${alone.map((o) => o.name).join(" und ")} mit Buchungsseite und allen Buchungen.`, `As no one else is in the team, ${alone.map((o) => o.name).join(" and ")} will also disappear, including the booking page and all bookings.`),
    upcoming > 0 && t(`${upcoming === 1 ? "Ein kommender Termin bleibt" : `${upcoming} kommende Termine bleiben`} in den Kalendern stehen, Kunden können dort aber nichts mehr über die App ändern.`, `${upcoming === 1 ? "One upcoming appointment stays" : `${upcoming} upcoming appointments stay`} in the calendars, but customers can no longer change anything there through the app.`),
    t("Das lässt sich nicht rückgängig machen.", "This can’t be undone."),
  ];
  return (
    <ConfirmButton action={deleteOwnAccount} label={t("Zugang löschen", "Delete account")} icon="trash" title={t("Zugang endgültig löschen?", "Delete account permanently?")} text={text.filter(Boolean).join(" ")} confirmLabel={t("Endgültig löschen", "Delete permanently")}>
      <label className="label mt-4" htmlFor="zugang-loeschen">{t("Zur Bestätigung deine E-Mail-Adresse: ", "To confirm, enter your email address: ")}{user.email}</label>
      <input className="input" id="zugang-loeschen" name="confirm" autoComplete="off" required />
    </ConfirmButton>
  );
}
