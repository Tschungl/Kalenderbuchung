import { deleteOwnAccount } from "@/app/dashboard/konto/actions";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { countUpcoming, soleMemberships } from "@/lib/closing";

/** Knopf zum Löschen des eigenen Zugangs. Die Rückfrage nennt, was dabei mit verschwindet. */
export async function DeleteAccount({ user }: { user: { id: string; email: string | null } }) {
  const { alone } = await soleMemberships(user.id);
  const upcoming = (await Promise.all(alone.map((o) => countUpcoming(o.id)))).reduce((sum, n) => sum + n, 0);
  const text = [
    "Dein Name, deine Verfügbarkeit und die Zugriffe auf deine Kalender werden gelöscht.",
    alone.length > 0 && `Weil sonst niemand im Team ist, verschwindet auch ${alone.map((o) => o.name).join(" und ")} mit Buchungsseite und allen Buchungen.`,
    upcoming > 0 && `${upcoming === 1 ? "Ein kommender Termin bleibt" : `${upcoming} kommende Termine bleiben`} in den Kalendern stehen, Kunden können dort aber nichts mehr über die App ändern.`,
    "Das lässt sich nicht rückgängig machen.",
  ];
  return (
    <ConfirmButton action={deleteOwnAccount} label="Zugang löschen" icon="trash" title="Zugang endgültig löschen?" text={text.filter(Boolean).join(" ")} confirmLabel="Endgültig löschen">
      <label className="label mt-4" htmlFor="zugang-loeschen">Zur Bestätigung deine E-Mail-Adresse: {user.email}</label>
      <input className="input" id="zugang-loeschen" name="confirm" autoComplete="off" required />
    </ConfirmButton>
  );
}
