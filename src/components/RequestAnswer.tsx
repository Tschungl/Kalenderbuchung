import type { Booking } from "@prisma/client";
import { Suspense } from "react";
import { acceptRequest, refuseRequest } from "@/app/booking/anfrage/actions";
import { requestDeadline } from "@/lib/deadline";
import { formatDateTime } from "@/lib/mail";
import { busyHosts, findRequest, originalOf } from "@/lib/requests";
import type { T } from "@/lib/texts/team";
import { RequestButtons } from "./RequestButtons";

type Props = {
  request: Pick<Booking, "id" | "startTime" | "createdAt" | "approvalToken">;
  customer: string;
  timeZone: string;
  t: T;
};

/** Antwort auf eine offene Anfrage, für die Seite aus der Mail und fürs Dashboard */
export function RequestAnswer({ request, customer, timeZone, t }: Props) {
  const token = request.approvalToken ?? "";
  return (
    <div className="space-y-3">
      <Suspense>
        <Background id={request.id} timeZone={timeZone} t={t} />
      </Suspense>
      <RequestButtons accept={acceptRequest.bind(null, token)} refuse={refuseRequest.bind(null, token)} start={request.startTime.toISOString()} customer={customer} />
      <p className="text-[0.8125rem] text-muted">{t("Ohne Antwort verfällt die Anfrage am ", "Without an answer, the request expires on ")}{formatDateTime(requestDeadline(request), timeZone, t.locale)}.</p>
    </div>
  );
}

/** Welcher Termin verschoben werden soll, und ob seit der Anfrage etwas anderes in einen Kalender gekommen ist */
async function Background({ id, timeZone, t }: { id: string; timeZone: string; t: T }) {
  const request = await findRequest({ id, status: "PENDING" });
  if (!request) return null;
  const [original, busy] = await Promise.all([originalOf(request), busyHosts(request)]);
  return (
    <>
      {original && <p className="text-sm text-soft">{t("Ersetzt den Termin am ", "Replaces the appointment on ")}{formatDateTime(original.startTime, timeZone, t.locale)}{t(". Er gilt, bis du bestätigst.", ", which stands until you confirm.")}</p>}
      {busy.length > 0 && (
        <p className="rounded-lg bg-warn-wash px-3 py-2 text-sm text-warn">
          {t("Zu dieser Zeit steht inzwischen etwas anderes im Kalender von ", "At this time, there is now something else in the calendar of ")}{new Intl.ListFormat(t.locale).format(busy)}.
        </p>
      )}
    </>
  );
}
