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
import { getT, pageTitle } from "@/lib/teamLanguage";
import { both, type Both } from "@/lib/texts/team";
import { sendTestMail } from "./actions";

export const generateMetadata = pageTitle("Betrieb", "Operations");

export default async function OperationsPage({ searchParams }: { searchParams: Promise<{ pruefen?: string | string[] }> }) {
  const t = await getT();
  const { user } = await requireMember();
  if (!isOperator(user)) notFound();
  const [{ pruefen }, { organizations, totals, brokenCalendars }] = await Promise.all([searchParams, operatorOverview()]);
  const everything = pruefen === "alles";
  const day = dateFormat(t.locale, { day: "numeric", month: "short", year: "numeric", timeZone: user.timeZone });
  const number = (n: number) => n.toLocaleString(t.locale);
  const calendars: Check = brokenCalendars
    ? { name: both("Getrennte Kalender", "Disconnected calendars"), state: "hint", text: both(`${brokenCalendars === 1 ? "Eine Person muss" : `${brokenCalendars} Personen müssen`} den eigenen Kalender neu verbinden. Die App hat ihnen dazu geschrieben.`, `${brokenCalendars === 1 ? "One person needs" : `${brokenCalendars} people need`} to reconnect their calendar. The app has emailed them about it.`) }
    : { name: both("Getrennte Kalender", "Disconnected calendars"), state: "ok", text: both("Alle verbundenen Kalender sind erreichbar", "All connected calendars can be reached") };
  return (
    <div className="space-y-8">
      <header>
        <h1 className="page-title">{t("Betrieb", "Operations")}</h1>
        <p className="mt-2 max-w-prose text-soft">
          {t("Diese Seite sehen nur die Personen, die unter OPERATOR_EMAILS eingetragen sind. Daten von Kunden der Organisationen stehen hier nicht.", "Only the people listed in OPERATOR_EMAILS can see this page. It contains no data about the organisations’ customers.")}
        </p>
        {process.env.APP_VERSION && <p className="mt-2 text-sm text-muted">{t("Version ", "Version ")}{process.env.APP_VERSION.slice(0, 7)}</p>}
      </header>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Tile label={t("Organisationen", "Organisations")} value={number(totals.organizations)} />
        <Tile label={t("Personen mit Zugang", "People with access")} value={number(totals.people)} />
        <Tile label={t("Buchungen in 30 Tagen", "Bookings in 30 days")} value={number(totals.recent)} />
        <Tile label={t("Kommende Termine", "Upcoming appointments")} value={number(totals.upcoming)} />
      </div>

      <Section title={t("Läuft alles?", "Is everything running?")} text={t("Dasselbe wie pruefen.mjs auf dem Server, nur im Browser.", "The same as pruefen.mjs on the server, but in the browser.")}>
        <Suspense key={String(everything)} fallback={<p className="text-soft" role="status">{t("Google, Microsoft, Mailserver und die anderen Dienste werden gefragt…", "Checking Google, Microsoft, the mail server and the other services…")}</p>}>
          <Checks remote={everything} more={calendars} />
        </Suspense>
        <div className="flex flex-wrap items-start gap-3 border-t border-line pt-5">
          <Link href="/dashboard/betrieb?pruefen=alles" prefetch={false} className="btn-secondary">
            <Icon name="repeat" className="h-4 w-4" />
            {t("Auch alle Zugänge prüfen", "Also check all credentials")}
          </Link>
          <ActionForm action={sendTestMail} className="space-y-2">
            <SubmitButton className="btn-secondary" busy={t("Wird verschickt…", "Sending…")}>
              <Icon name="mail" className="h-4 w-4" />
              {t("Test-Mail an mich", "Send me a test email")}
            </SubmitButton>
          </ActionForm>
        </div>
      </Section>

      <section className="space-y-3" aria-label={t("Organisationen", "Organisations")}>
        <h2 className="section-title">{t("Organisationen", "Organisations")}</h2>
        <div className="card p-0">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-muted">
              <tr>
                <th className="px-4 py-3 font-medium sm:px-5">{t("Name", "Name")}</th>
                <th className="py-3 pr-4 text-right font-medium sm:pr-5">{t("Mitglieder", "Members")}</th>
                <th className="py-3 pr-4 text-right font-medium sm:pr-5"><span className="max-sm:hidden">{t("Buchungen in 30 Tagen", "Bookings in 30 days")}</span><span className="sm:hidden">{t("30 Tage", "30 days")}</span></th>
                <th className="py-3 pr-5 text-right font-medium max-md:hidden">{t("Letzte Buchung", "Last booking")}</th>
                <th className="py-3 pr-5 text-right font-medium max-md:hidden">{t("Dabei seit", "Joined")}</th>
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
                  <td className="py-3 pr-5 text-right text-soft max-md:hidden">{org.last ? day.format(org.last) : t("noch keine", "none yet")}</td>
                  <td className="py-3 pr-5 text-right text-soft max-md:hidden">{day.format(org.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {totals.organizations > MAX_LISTED && <p className="text-sm text-muted">{t("Gezeigt sind die ", "Showing the ")}{MAX_LISTED}{t(" mit den meisten Buchungen.", " with the most bookings.")}</p>}
      </section>
    </div>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="card max-sm:p-4">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 text-3xl font-bold tracking-tight">{value}</p>
    </div>
  );
}

const STATES: Record<State, { mark: React.ReactNode; label: Both; color: string }> = {
  error: { mark: <Icon name="close" className="h-4 w-4" />, label: both("Fehler", "Error"), color: "bg-bad-wash text-bad" },
  hint: { mark: "!", label: both("Hinweis", "Note"), color: "bg-warn-wash text-warn" },
  ok: { mark: <Icon name="check" className="h-4 w-4" />, label: both("In Ordnung", "OK"), color: "bg-good-wash text-good" },
  off: { mark: "–", label: both("Aus", "Off"), color: "bg-raised text-soft" },
};

/** Alle Prüfungen, was zu tun ist steht oben */
async function Checks({ remote, more }: { remote: boolean; more: Check }) {
  const t = await getT();
  const checks = [...(await checkSetup({ remote })), more];
  return (
    <ul className="space-y-4">
      {(Object.keys(STATES) as State[]).flatMap((state) =>
        checks.filter((check) => check.state === state).map(({ name, text }) => (
          <li key={t(name)} className="flex gap-3">
            <span className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-sm font-bold ${STATES[state].color}`}>
              <span aria-hidden="true">{STATES[state].mark}</span>
              <span className="sr-only">{t(STATES[state].label)}</span>
            </span>
            <span className="min-w-0 [overflow-wrap:anywhere]">
              <span className="block font-semibold">{t(name)}</span>
              <span className="block text-sm text-soft">{t(text)}</span>
            </span>
          </li>
        )),
      )}
    </ul>
  );
}
