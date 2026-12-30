import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { Icon } from "@/components/ui/Icon";
import { Section } from "@/components/ui/Section";
import { dateFormat } from "@/lib/format";
import { MAX_LISTED, isOperator, operatorOverview } from "@/lib/operator";
import { requireMember } from "@/lib/session";
import { checkSetup, type Check, type State } from "@/lib/setupCheck";
import { sendTestMail } from "./actions";

export const metadata = { title: "Betrieb" };

const number = (n: number) => n.toLocaleString("de-DE");

export default async function OperationsPage({ searchParams }: { searchParams: Promise<{ pruefen?: string | string[] }> }) {
  const { user } = await requireMember();
  if (!isOperator(user)) notFound();
  const [{ pruefen }, { organizations, totals, brokenCalendars }] = await Promise.all([searchParams, operatorOverview()]);
  const everything = pruefen === "alles";
  const day = dateFormat("de-DE", { day: "numeric", month: "short", year: "numeric", timeZone: user.timeZone });
  const calendars: Check = brokenCalendars
    ? { name: "Getrennte Kalender", state: "hint", text: `${brokenCalendars === 1 ? "Eine Person muss" : `${brokenCalendars} Personen müssen`} den eigenen Kalender neu verbinden. Die App hat ihnen dazu geschrieben.` }
    : { name: "Getrennte Kalender", state: "ok", text: "Alle verbundenen Kalender sind erreichbar" };
  return (
    <div className="space-y-8">
      <header>
        <h1 className="page-title">Betrieb</h1>
        <p className="mt-2 max-w-prose text-soft">
          Diese Seite sehen nur die Personen, die unter OPERATOR_EMAILS eingetragen sind. Daten von Kunden der Organisationen stehen hier nicht.
        </p>
        {process.env.APP_VERSION && <p className="mt-2 text-sm text-muted">Version {process.env.APP_VERSION.slice(0, 7)}</p>}
      </header>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Tile label="Organisationen" value={totals.organizations} />
        <Tile label="Personen mit Zugang" value={totals.people} />
        <Tile label="Buchungen in 30 Tagen" value={totals.recent} />
        <Tile label="Kommende Termine" value={totals.upcoming} />
      </div>

      <Section title="Läuft alles?" text="Dasselbe wie pruefen.mjs auf dem Server, nur im Browser.">
        <Suspense key={String(everything)} fallback={<p className="text-soft" role="status">Google, Microsoft, Mailserver und die anderen Dienste werden gefragt…</p>}>
          <Checks remote={everything} more={calendars} />
        </Suspense>
        <div className="flex flex-wrap items-start gap-3 border-t border-line pt-5">
          <Link href="/dashboard/betrieb?pruefen=alles" prefetch={false} className="btn-secondary">
            <Icon name="repeat" className="h-4 w-4" />
            Auch alle Zugänge prüfen
          </Link>
          <ActionForm action={sendTestMail} className="space-y-2">
            <SubmitButton className="btn-secondary" busy="Wird verschickt…">
              <Icon name="mail" className="h-4 w-4" />
              Test-Mail an mich
            </SubmitButton>
          </ActionForm>
        </div>
      </Section>

      <section className="space-y-3" aria-label="Organisationen">
        <h2 className="section-title">Organisationen</h2>
        <div className="card p-0">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-muted">
              <tr>
                <th className="px-4 py-3 font-medium sm:px-5">Name</th>
                <th className="py-3 pr-4 text-right font-medium sm:pr-5">Mitglieder</th>
                <th className="py-3 pr-4 text-right font-medium sm:pr-5"><span className="max-sm:hidden">Buchungen in </span>30 Tage<span className="max-sm:hidden">n</span></th>
                <th className="py-3 pr-5 text-right font-medium max-md:hidden">Letzte Buchung</th>
                <th className="py-3 pr-5 text-right font-medium max-md:hidden">Dabei seit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line tabular-nums">
              {organizations.map((org) => (
                <tr key={org.id}>
                  <td className="px-4 py-3 sm:px-5 [overflow-wrap:anywhere]">
                    <a href={`/${org.slug}`} target="_blank" className="font-semibold hover:underline">{org.name}</a>
                  </td>
                  <td className="py-3 pr-4 text-right sm:pr-5">{number(org.members)}</td>
                  <td className="py-3 pr-4 text-right sm:pr-5">{number(org.recent)}</td>
                  <td className="py-3 pr-5 text-right text-soft max-md:hidden">{org.last ? day.format(org.last) : "noch keine"}</td>
                  <td className="py-3 pr-5 text-right text-soft max-md:hidden">{day.format(org.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {totals.organizations > MAX_LISTED && <p className="text-sm text-muted">Gezeigt sind die {MAX_LISTED} mit den meisten Buchungen.</p>}
      </section>
    </div>
  );
}

function Tile({ label, value }: { label: string; value: number }) {
  return (
    <div className="card max-sm:p-4">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 text-3xl font-bold tracking-tight">{number(value)}</p>
    </div>
  );
}

const STATES: Record<State, { mark: React.ReactNode; label: string; color: string }> = {
  error: { mark: <Icon name="close" className="h-4 w-4" />, label: "Fehler", color: "bg-bad-wash text-bad" },
  hint: { mark: "!", label: "Hinweis", color: "bg-warn-wash text-warn" },
  ok: { mark: <Icon name="check" className="h-4 w-4" />, label: "In Ordnung", color: "bg-good-wash text-good" },
  off: { mark: "–", label: "Aus", color: "bg-raised text-soft" },
};

/** Alle Prüfungen, was zu tun ist steht oben */
async function Checks({ remote, more }: { remote: boolean; more: Check }) {
  const checks = [...(await checkSetup({ remote })), more];
  return (
    <ul className="space-y-4">
      {(Object.keys(STATES) as State[]).flatMap((state) =>
        checks.filter((check) => check.state === state).map(({ name, text }) => (
          <li key={name} className="flex gap-3">
            <span className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-sm font-bold ${STATES[state].color}`}>
              <span aria-hidden="true">{STATES[state].mark}</span>
              <span className="sr-only">{STATES[state].label}</span>
            </span>
            <span className="min-w-0 [overflow-wrap:anywhere]">
              <span className="block font-semibold">{name}</span>
              <span className="block text-sm text-soft">{text}</span>
            </span>
          </li>
        )),
      )}
    </ul>
  );
}
