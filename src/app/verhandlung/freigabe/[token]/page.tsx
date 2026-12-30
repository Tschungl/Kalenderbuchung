import { notFound, redirect } from "next/navigation";
import { Fact, Facts } from "@/components/Facts";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/mail";
import { decideApproval, suggestedStarts, type ApprovalResult } from "@/lib/negotiation/approval";
import { editorOf } from "@/lib/session";
import { APP_VIEWPORT } from "@/lib/theme";

const RESULT: Record<ApprovalResult, { title: string; text: string }> = {
  gebucht: { title: "Freigegeben und gebucht", text: "Der Termin steht im Kalender, der Kunde ist eingeladen." },
  abgelehnt: { title: "Abgelehnt", text: "Der Kunde ist informiert und kann eine andere Zeit wählen." },
  belegt: {
    title: "Diese Zeit ist inzwischen belegt",
    text: "Der Termin wurde nicht gebucht. Der Kunde ist informiert und kann eine andere Zeit wählen.",
  },
  vergeben: { title: "Diese Zeit ist inzwischen belegt", text: "Sie wurde nicht gebucht. Nimm eine der anderen Zeiten oder lehne ab." },
  erledigt: { title: "Schon erledigt", text: "Diese Anfrage ist nicht mehr offen. Du musst nichts weiter tun." },
};

export const viewport = APP_VIEWPORT;
export const metadata = { title: "Zeit freigeben" };

/**
 * Freigabe-Seite für den Gastgeber. Die Entscheidung läuft über Buttons (POST),
 * damit Link-Vorschauen in Mailprogrammen nichts auslösen.
 */
export default async function ApprovalPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ ergebnis?: string }>;
}) {
  const { token } = await params;
  const { ergebnis } = await searchParams;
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
          <h1 className="page-title">{result.title}</h1>
          <p className="mt-2 text-soft">{result.text}</p>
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
    redirect(`/verhandlung/freigabe/${token}?ergebnis=${await decideApproval(token, approve, by ?? undefined, start ? new Date(start) : undefined)}`);
  }

  return (
    <main className="app mx-auto max-w-xl px-4 py-8 sm:py-16">
      <div className="card space-y-6">
        <div>
          <h1 className="page-title">{several ? "Welche Zeit passt dir?" : "Ausnahmezeit freigeben?"}</h1>
          <p className="mt-1 text-soft">{neg.customerName} möchte „{neg.eventType.title}“ {several ? "buchen. Such dir eine Zeit aus, der Termin steht dann sofort." : "außerhalb der üblichen Zeiten buchen."}</p>
        </div>
        {ergebnis === "vergeben" && <p role="alert" className="rounded-lg bg-warn-wash p-3 text-sm text-warn">{RESULT.vergeben.title}. {RESULT.vergeben.text}</p>}
        {several && (
          <ul className="divide-y divide-line border-y border-line">
            {starts.map((start) => (
              <li key={start.getTime()} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span className="font-bold">{formatDateTime(start, hostTz)}</span>
                <form action={decide.bind(null, true, start.toISOString())}>
                  <button className="btn btn-sm" aria-label={`${formatDateTime(start, hostTz)} buchen`}>Diese Zeit buchen</button>
                </form>
              </li>
            ))}
          </ul>
        )}
        <Facts>
          {!several && <Fact label="Wann"><span className="text-base font-bold">{formatDateTime(neg.pendingStart, hostTz)}</span></Fact>}
          <Fact label="Dauer">{neg.durationMin ?? neg.eventType.durationMin} Minuten</Fact>
          <Fact label="Kunde">{neg.customerName}{neg.customerEmail && <>, <a className="link" href={`mailto:${neg.customerEmail}`}>{neg.customerEmail}</a></>}</Fact>
          {neg.customerCompany && <Fact label="Firma">{neg.customerCompany}</Fact>}
          {neg.pendingReason && <Fact label="Begründung">{neg.pendingReason}</Fact>}
        </Facts>
        <div className="flex flex-wrap gap-3">
          {!several && <form action={decide.bind(null, true, undefined)}><button className="btn">Freigeben und buchen</button></form>}
          <form action={decide.bind(null, false, undefined)}><button className="btn-secondary">{several ? "Keine passt" : "Ablehnen"}</button></form>
        </div>
      </div>
    </main>
  );
}
