import type { Booking } from "@prisma/client";
import { Suspense } from "react";
import { acceptRequest, refuseRequest } from "@/app/booking/anfrage/actions";
import { requestDeadline } from "@/lib/deadline";
import { formatDateTime } from "@/lib/mail";
import { busyHosts, findRequest, originalOf } from "@/lib/requests";
import { RequestButtons } from "./RequestButtons";

type Props = {
  request: Pick<Booking, "id" | "startTime" | "createdAt" | "approvalToken">;
  customer: string;
  timeZone: string;
};

/** Antwort auf eine offene Anfrage, für die Seite aus der Mail und fürs Dashboard */
export function RequestAnswer({ request, customer, timeZone }: Props) {
  const token = request.approvalToken ?? "";
  return (
    <div className="space-y-3">
      <Suspense>
        <Background id={request.id} timeZone={timeZone} />
      </Suspense>
      <RequestButtons accept={acceptRequest.bind(null, token)} refuse={refuseRequest.bind(null, token)} start={request.startTime.toISOString()} customer={customer} />
      <p className="text-[0.8125rem] text-muted">Ohne Antwort verfällt die Anfrage am {formatDateTime(requestDeadline(request), timeZone)}.</p>
    </div>
  );
}

/** Welcher Termin verschoben werden soll, und ob seit der Anfrage etwas anderes in einen Kalender gekommen ist */
async function Background({ id, timeZone }: { id: string; timeZone: string }) {
  const request = await findRequest({ id, status: "PENDING" });
  if (!request) return null;
  const [original, busy] = await Promise.all([originalOf(request), busyHosts(request)]);
  return (
    <>
      {original && <p className="text-sm text-soft">Ersetzt den Termin am {formatDateTime(original.startTime, timeZone)}. Er gilt, bis du bestätigst.</p>}
      {busy.length > 0 && (
        <p className="rounded-lg bg-warn-wash px-3 py-2 text-sm text-warn">
          Zu dieser Zeit steht inzwischen etwas anderes im Kalender von {new Intl.ListFormat("de").format(busy)}.
        </p>
      )}
    </>
  );
}
