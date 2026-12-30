import { Icon } from "@/components/ui/Icon";
import { WarmLink } from "@/components/ui/WarmLink";
import { formatDateTime, mailEnabled } from "@/lib/mail";
import { getT } from "@/lib/teamLanguage";

/** Bestätigung oben auf einer Seite, nachdem etwas geklappt hat */
export const Done = ({ children }: { children: React.ReactNode }) => (
  <p role="status" className="flex items-start gap-2 rounded-xl bg-good-wash px-4 py-3 text-sm font-medium text-good [overflow-wrap:anywhere]">
    <Icon name="check" className="h-5 w-5" />
    <span className="min-w-0">{children}</span>
  </p>
);

/** Steht über einer Seite, wenn nicht alles geklappt hat */
export const Missed = ({ children }: { children: React.ReactNode }) => (
  <p role="status" className="flex items-start gap-2 rounded-xl bg-warn-wash px-4 py-3 text-sm font-medium text-warn [overflow-wrap:anywhere]">
    <Icon name="close" className="h-5 w-5" />
    <span className="min-w-0">{children}</span>
  </p>
);

type Props = {
  booking: { startTime: Date; groupId: string | null; eventType: { title: string }; attendees: { id: string; name: string; email: string | null; isGuest: boolean }[] };
  /** Der Termin wurde verschoben, sonst gerade eingetragen */
  moved: boolean;
  /** So viele Termine hat die Serie, wenn gerade eine eingetragen wurde */
  series?: number;
  timeZone: string;
};

/** Zum Vorlesen am Telefon: was jetzt gilt und ob der Kunde davon Post bekommt */
export async function Changed({ booking, moved, series = 1, timeZone }: Props) {
  const t = await getT();
  const several = series > 1;
  const customer = booking.attendees.find((a) => !a.isGuest) ?? booking.attendees[0];
  if (!customer) return t("Der Termin ist gespeichert.", "The appointment has been saved.");
  const time = formatDateTime(booking.startTime, timeZone, t.locale);
  const at = t(`am ${time}`, `on ${time}`);
  return (
    <>
      {several ? t(`${series} Termine ${booking.eventType.title} mit ${customer.name} stehen im Kalender, der erste ${at}.`, `${series} appointments ${booking.eventType.title} with ${customer.name} are in the calendar, the first ${at}.`) : booking.groupId ? t(`${customer.name} hat jetzt einen Platz bei ${booking.eventType.title} ${at}.`, `${customer.name} now has a place in ${booking.eventType.title} ${at}.`) : t(`${booking.eventType.title} mit ${customer.name} ${moved ? "ist jetzt" : "steht"} ${at}${moved ? "" : " im Kalender"}.`, `${booking.eventType.title} with ${customer.name} is ${moved ? "now" : "in the calendar"} ${at}.`)}{" "}
      {!customer.email ? t("Ohne E-Mail-Adresse geht keine Nachricht raus.", "Without an email address, no message is sent.") : mailEnabled() && t(`Die ${moved ? "neue Zeit" : several ? "Bestätigung mit allen Terminen" : "Bestätigung"} geht an ${customer.email}.`, `The ${moved ? "new time" : several ? "confirmation with all appointments" : "confirmation"} will be sent to ${customer.email}.`)}{" "}
      <WarmLink href={`/dashboard/kunden/${customer.id}`} className="underline underline-offset-4">{t("Alle Termine mit ", "All appointments with ")}{customer.name}</WarmLink>
    </>
  );
}
