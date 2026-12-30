import { Icon } from "@/components/ui/Icon";
import { LinkedText } from "@/components/ui/LinkedText";
import type { Booked } from "@/lib/bookedResult";
import { CalendarLinks } from "./CalendarLinks";
import { HostNote } from "./HostNote";
import { useTexts } from "./VoiceProvider";

export function Confirmation({
  result,
  place,
  text,
  rescheduled,
  embed,
}: {
  result: Booked;
  place: string | null;
  text?: string | null;
  rescheduled: boolean;
  embed?: boolean;
}) {
  const tx = useTexts();
  const names = result.guestNames.join(", ");
  const invited = names ? tx.invitationSentTo(names) : tx.invitationSent;
  const mailed = names ? tx.mailSentTo(names) : tx.mailSent;
  // Meist ist diese Seite dann schon auf dem Weg dorthin. Eingebettet ohne aktuelles embed.js bleibt sie stehen.
  const onward = result.continueAt && (
    <p className="mt-6">
      <a href={result.continueAt} target="_top" className="btn [overflow-wrap:anywhere]">{tx.continueTo(new URL(result.continueAt).hostname.replace(/^www\./, ""))}</a>
    </p>
  );
  if (result.pending) {
    return (
      <div className="flex min-h-[20rem] max-w-md flex-col justify-center">
        <span className="grid h-14 w-14 place-items-center rounded-full bg-accent-wash text-accent-text">
          <Icon name="mail" className="h-7 w-7" />
        </span>
        <h2 className="mt-5 text-2xl font-bold">{rescheduled ? tx.newTimeRequested : tx.requestIsSent}</h2>
        <p className="mt-2 text-soft">{tx.waitForConfirmation}{result.keepsOldTime && ` ${tx.oldTimeStands}`}</p>
        {onward}
        <ManageLink token={result.manageToken} embed={embed}>{tx.changeRequest}</ManageLink>
      </div>
    );
  }
  return (
    <div className="flex min-h-[20rem] max-w-md flex-col justify-center">
      <span className="grid h-14 w-14 place-items-center rounded-full bg-good-wash text-good">
        <Icon name="check" className="h-7 w-7" pathClassName="check-draw" />
      </span>
      <h2 className="mt-5 text-2xl font-bold">{rescheduled ? tx.moved : tx.booked}</h2>
      {result.hostName && <p className="mt-2">{tx.yourHost(result.hostName)}</p>}
      {(!result.group || result.group.mailed) && <p className="mt-2 text-soft">{result.group ? mailed : invited}</p>}
      {text && <LinkedText className="mt-4">{text}</LinkedText>}
      {onward}
      {result.note && <div className="mt-6"><HostNote>{result.note}</HostNote></div>}
      {result.meetingUrl && (
        <p className="mt-6">
          <span className="block text-sm font-semibold">{tx.videoLink}</span>
          <a href={result.meetingUrl} target="_blank" rel="noreferrer" className="link break-all text-sm">{result.meetingUrl}</a>
        </p>
      )}
      {place && (
        <p className="mt-6 text-sm">
          <span className="block font-semibold">{tx.place}</span>
          {place}
        </p>
      )}
      <CalendarLinks links={result.calendarLinks} className="mt-6" />
      {result.changeable && <ManageLink token={result.manageToken} embed={embed}>{tx.changeBooking}</ManageLink>}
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
