import { Icon } from "@/components/ui/Icon";
import type { Booked } from "@/lib/bookedResult";
import { t, type Anrede } from "@/lib/salutation";
import { CalendarLinks } from "./CalendarLinks";

export function Confirmation({
  result,
  place,
  text,
  rescheduled,
  embed,
  anrede,
}: {
  result: Booked;
  place: string | null;
  text?: string | null;
  rescheduled: boolean;
  embed?: boolean;
  anrede?: Anrede;
}) {
  const tx = t(anrede);
  if (result.pending) {
    return (
      <div className="flex min-h-[20rem] max-w-md flex-col justify-center">
        <span className="grid h-14 w-14 place-items-center rounded-full bg-accent-wash text-accent-text">
          <Icon name="mail" className="h-7 w-7" />
        </span>
        <h2 className="mt-5 text-2xl font-bold">{rescheduled ? "Die neue Zeit ist angefragt" : "Die Anfrage ist gesendet"}</h2>
        <p className="mt-2 text-soft">{tx.waitForConfirmation}{result.keepsOldTime && ` ${tx.oldTimeStands}`}</p>
        <ManageLink token={result.manageToken} embed={embed}>Anfrage ändern oder zurückziehen</ManageLink>
      </div>
    );
  }
  return (
    <div className="flex min-h-[20rem] max-w-md flex-col justify-center">
      <span className="grid h-14 w-14 place-items-center rounded-full bg-good-wash text-good">
        <Icon name="check" className="h-7 w-7" pathClassName="check-draw" />
      </span>
      <h2 className="mt-5 text-2xl font-bold">{rescheduled ? "Der Termin ist verschoben" : "Der Termin steht"}</h2>
      <p className="mt-2 text-soft">
        {result.guestNames.length ? tx.invitedAlso(result.guestNames.join(", ")) : "Eine Kalendereinladung ist unterwegs."}
      </p>
      {text && <p className="mt-4 whitespace-pre-line">{text}</p>}
      {result.meetingUrl && (
        <p className="mt-6">
          <span className="block text-sm font-semibold">Link zur Videokonferenz</span>
          <a href={result.meetingUrl} target="_blank" rel="noreferrer" className="link break-all text-sm">{result.meetingUrl}</a>
        </p>
      )}
      {place && (
        <p className="mt-6 text-sm">
          <span className="block font-semibold">Ort</span>
          {place}
        </p>
      )}
      <CalendarLinks links={result.calendarLinks} className="mt-6" />
      {result.changeable && <ManageLink token={result.manageToken} embed={embed}>Termin verschieben oder absagen</ManageLink>}
    </div>
  );
}

function ManageLink({ token, embed, children }: { token: string; embed?: boolean; children: string }) {
  return (
    <p className="mt-8">
      <a href={`/booking/${token}`} target={embed ? "_blank" : undefined} rel="noreferrer" className="btn-secondary">{children}</a>
    </p>
  );
}
