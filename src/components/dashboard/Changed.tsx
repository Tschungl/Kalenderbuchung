import { Icon } from "@/components/ui/Icon";
import { WarmLink } from "@/components/ui/WarmLink";
import { formatDateTime, mailEnabled } from "@/lib/mail";

/** Bestätigung oben auf einer Seite, nachdem etwas geklappt hat */
export const Done = ({ children }: { children: React.ReactNode }) => (
  <p role="status" className="flex items-start gap-2 rounded-xl bg-good-wash px-4 py-3 text-sm font-medium text-good [overflow-wrap:anywhere]">
    <Icon name="check" className="h-5 w-5" />
    <span className="min-w-0">{children}</span>
  </p>
);

type Props = {
  booking: { startTime: Date; groupId: string | null; eventType: { title: string }; attendees: { id: string; name: string; email: string | null; isGuest: boolean }[] };
  /** Der Termin wurde verschoben, sonst gerade eingetragen */
  moved: boolean;
  timeZone: string;
};

/** Zum Vorlesen am Telefon: was jetzt gilt und ob der Kunde davon Post bekommt */
export function Changed({ booking, moved, timeZone }: Props) {
  const customer = booking.attendees.find((a) => !a.isGuest) ?? booking.attendees[0];
  if (!customer) return "Der Termin ist gespeichert.";
  const at = `am ${formatDateTime(booking.startTime, timeZone)}`;
  return (
    <>
      {booking.groupId ? `${customer.name} hat jetzt einen Platz bei ${booking.eventType.title} ${at}.` : `${booking.eventType.title} mit ${customer.name} ${moved ? "ist jetzt" : "steht"} ${at}${moved ? "" : " im Kalender"}.`}{" "}
      {!customer.email ? "Ohne E-Mail-Adresse geht keine Nachricht raus." : mailEnabled() && `Die ${moved ? "neue Zeit" : "Bestätigung"} geht an ${customer.email}.`}{" "}
      <WarmLink href={`/dashboard/kunden/${customer.id}`} className="underline underline-offset-4">Alle Termine mit {customer.name}</WarmLink>
    </>
  );
}
