import { notFound, redirect } from "next/navigation";
import { TeamLanguage } from "@/components/TeamLanguage";
import { Fact, Facts } from "@/components/Facts";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/mail";
import { decideApproval, type ApprovalResult } from "@/lib/negotiation/approval";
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
  erledigt: { title: both("Schon erledigt", "Already dealt with"), text: both("Diese Anfrage ist nicht mehr offen. Du musst nichts weiter tun.", "This request is no longer open. You don’t need to do anything else.") },
};

export const viewport = APP_VIEWPORT;
export const generateMetadata = openPageTitle("Ausnahmezeit freigeben", "Approve exceptional time");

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

  async function decide(approve: boolean) {
    "use server";
    const by = await editorOf({ organizationId, hostId, coHostIds });
    redirect(`/verhandlung/freigabe/${token}?ergebnis=${await decideApproval(token, approve, by ?? undefined)}${lang ? `&lang=${t.lang}` : ""}`);
  }

  return (
    <TeamLanguage language={t.language}>
      <main className="app mx-auto max-w-xl px-4 py-8 sm:py-16">
        <div className="card space-y-6">
          <div>
            <h1 className="page-title">{t("Ausnahmezeit freigeben?", "Approve exceptional time?")}</h1>
            <p className="mt-1 text-soft">{neg.customerName}{t(" möchte „", " would like to book “")}{neg.eventType.title}{t("“ außerhalb der üblichen Zeiten buchen.", "” outside the usual times.")}</p>
          </div>
          <Facts>
            <Fact label={t("Wann", "When")}><span className="text-base font-bold">{formatDateTime(neg.pendingStart, hostTz, t.locale)}</span></Fact>
            <Fact label={t("Dauer", "Duration")}>{neg.durationMin ?? neg.eventType.durationMin}{t(" Minuten", " minutes")}</Fact>
            <Fact label={t("Kunde", "Customer")}>{neg.customerName}{neg.customerEmail && <>, <a className="link" href={`mailto:${neg.customerEmail}`}>{neg.customerEmail}</a></>}</Fact>
            {neg.customerCompany && <Fact label={t("Firma", "Company")}>{neg.customerCompany}</Fact>}
            {neg.pendingReason && <Fact label={t("Begründung", "Reason")}>{neg.pendingReason}</Fact>}
          </Facts>
          <div className="flex flex-wrap gap-3">
            <form action={decide.bind(null, true)}><button className="btn">{t("Freigeben und buchen", "Approve and book")}</button></form>
            <form action={decide.bind(null, false)}><button className="btn-secondary">{t("Ablehnen", "Decline")}</button></form>
          </div>
        </div>
      </main>
    </TeamLanguage>
  );
}
