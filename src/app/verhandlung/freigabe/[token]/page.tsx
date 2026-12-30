import { notFound, redirect } from "next/navigation";
import { TeamLanguage } from "@/components/TeamLanguage";
import { Fact, Facts } from "@/components/Facts";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/mail";
import { decideApproval, suggestedStarts, type ApprovalResult } from "@/lib/negotiation/approval";
import { editorOf } from "@/lib/session";
import { getT, openPageTitle } from "@/lib/teamLanguage";
import { both, type Both } from "@/lib/texts/team";
import { APP_VIEWPORT } from "@/lib/theme";

const RESULT: Record<ApprovalResult, { title: Both; text: Both }> = {
  gebucht: { title: both("Freigegeben und gebucht", "Approved and booked"), text: both("Der Termin steht im Kalender, der Kunde ist eingeladen.", "The appointment is in the calendar and the customer has been invited.") },
  abgelehnt: { title: both("Abgelehnt", "Declined"), text: both("Der Kunde ist informiert und kann eine andere Zeit wählen.", "The customer has been informed and can choose another time.") },
  belegt: {
    title: both("Diese Zeit ist inzwischen belegt", "This time has been taken in the meantime"),
    text: both("Der Termin wurde nicht gebucht. Der Kunde ist informiert und kann eine andere Zeit wählen.", "The appointment was not booked. The customer has been informed and can choose another time."),
  },
  vergeben: { title: both("Diese Zeit ist inzwischen belegt", "This time has been taken in the meantime"), text: both("Sie wurde nicht gebucht. Nimm eine der anderen Zeiten oder lehne ab.", "It was not booked. Choose one of the other times or decline.") },
  erledigt: { title: both("Schon erledigt", "Already dealt with"), text: both("Diese Anfrage ist nicht mehr offen. Du musst nichts weiter tun.", "This request is no longer open. You don’t need to do anything else.") },
};

export const viewport = APP_VIEWPORT;
export const generateMetadata = openPageTitle("Zeit freigeben", "Approve time");

/**
 * Freigabe-Seite für den Gastgeber. Die Entscheidung läuft über Buttons (POST),
 * damit Link-Vorschauen in Mailprogrammen nichts auslösen.
 */
export default async function ApprovalPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ ergebnis?: string; lang?: string }>;
}) {
  const { token } = await params;
  const { ergebnis, lang } = await searchParams;
  const t = await getT(lang);
  const neg = await db.negotiation.findUnique({
    where: { approvalToken: token },
    include: { eventType: { include: { hosts: { orderBy: { id: "asc" }, include: { user: true } } } } },
  });
  if (!neg?.pendingStart) {
    // Nach der Entscheidung gibt es das Token nicht mehr, dann zählt nur noch das Ergebnis
    const result = Object.hasOwn(RESULT, ergebnis ?? "") ? RESULT[ergebnis as ApprovalResult] : null;
    if (!result) notFound();
    return (
      <main className="app mx-auto max-w-xl px-4 py-8 sm:py-16">
        <div className="card">
          <h1 className="page-title">{t(result.title)}</h1>
          <p className="mt-2 text-soft">{t(result.text)}</p>
        </div>
      </main>
    );
  }
  const { organizationId, eventType: { hosts } } = neg;
  const [hostId, ...coHostIds] = hosts.map((h) => h.userId);
  const hostTz = hosts[0]?.user.timeZone ?? "Europe/Berlin";

  const starts = suggestedStarts(neg);
  const several = neg.pendingStarts.length > 1 || ergebnis === "vergeben";

  async function decide(approve: boolean, start?: string) {
    "use server";
    const by = await editorOf({ organizationId, hostId, coHostIds });
    redirect(`/verhandlung/freigabe/${token}?ergebnis=${await decideApproval(token, approve, by ?? undefined, start ? new Date(start) : undefined)}${lang ? `&lang=${t.lang}` : ""}`);
  }

  return (
    <TeamLanguage language={t.language}>
      <main className="app mx-auto max-w-xl px-4 py-8 sm:py-16">
        <div className="card space-y-6">
          <div>
            <h1 className="page-title">{several ? t("Welche Zeit passt dir?", "Which time suits you?") : t("Ausnahmezeit freigeben?", "Approve exceptional time?")}</h1>
            <p className="mt-1 text-soft">{neg.customerName}{t(" möchte „", " would like to book “")}{neg.eventType.title}{several
              ? t("“ buchen. Such dir eine Zeit aus, der Termin steht dann sofort.", "”. Choose a time and the appointment is booked straight away.")
              : t("“ außerhalb der üblichen Zeiten buchen.", "” outside the usual times.")}</p>
          </div>
          {ergebnis === "vergeben" && <p role="alert" className="rounded-lg bg-warn-wash p-3 text-sm text-warn">{t(RESULT.vergeben.title)}. {t(RESULT.vergeben.text)}</p>}
          {several && (
            <ul className="divide-y divide-line border-y border-line">
              {starts.map((start) => {
                const when = formatDateTime(start, hostTz, t.locale);
                return (
                  <li key={start.getTime()} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <span className="font-bold">{when}</span>
                    <form action={decide.bind(null, true, start.toISOString())}>
                      <button className="btn btn-sm" aria-label={t(`${when} buchen`, `Book ${when}`)}>{t("Diese Zeit buchen", "Book this time")}</button>
                    </form>
                  </li>
                );
              })}
            </ul>
          )}
          <Facts>
            {!several && <Fact label={t("Wann", "When")}><span className="text-base font-bold">{formatDateTime(neg.pendingStart, hostTz, t.locale)}</span></Fact>}
            <Fact label={t("Dauer", "Duration")}>{neg.durationMin ?? neg.eventType.durationMin}{t(" Minuten", " minutes")}</Fact>
            <Fact label={t("Kunde", "Customer")}>{neg.customerName}{neg.customerEmail && <>, <a className="link" href={`mailto:${neg.customerEmail}`}>{neg.customerEmail}</a></>}</Fact>
            {neg.customerCompany && <Fact label={t("Firma", "Company")}>{neg.customerCompany}</Fact>}
            {neg.pendingReason && <Fact label={t("Begründung", "Reason")}>{neg.pendingReason}</Fact>}
          </Facts>
          <div className="flex flex-wrap gap-3">
            {!several && <form action={decide.bind(null, true, undefined)}><button className="btn">{t("Freigeben und buchen", "Approve and book")}</button></form>}
            <form action={decide.bind(null, false, undefined)}><button className="btn-secondary">{several ? t("Keine passt", "None of these") : t("Ablehnen", "Decline")}</button></form>
          </div>
        </div>
      </main>
    </TeamLanguage>
  );
}
