import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { appHost, verifyRecordName, verifyRecordValue } from "@/lib/domains";
import { removeCustomDomain, setCustomDomain, verifyCustomDomain } from "@/app/dashboard/settings/actions";

type Props = { customDomain: string | null; domainToken: string; domainVerifiedAt: Date | null; manager: boolean };

export function DomainSettings({ customDomain, domainToken, domainVerifiedAt, manager }: Props) {
  const target = appHost().replace(/:\d+$/, "");
  return (
    <section className="card space-y-4">
      <div>
        <h2 className="section-title">Eigene Domain</h2>
        <p className="text-sm text-soft">
          Die Buchungsseite unter einer eigenen Adresse anbieten, z.B. <code>termine.firma.de</code>. HTTPS wird automatisch
          eingerichtet.
        </p>
      </div>
      {customDomain ? (
        <div className="space-y-3 text-sm">
          <p>
            <span className="font-medium">{customDomain}</span>{" "}
            {domainVerifiedAt ? (
              <span className="text-good">aktiv</span>
            ) : (
              <span className="text-warn">wartet auf DNS-Prüfung</span>
            )}
          </p>
          {!domainVerifiedAt && (
            <div className="space-y-2 rounded-lg bg-raised p-3">
              <p>Beim Domain-Anbieter zwei Einträge anlegen, dann auf „Prüfen“ klicken:</p>
              <table className="w-full text-left text-xs">
                <thead className="text-muted">
                  <tr><th className="pr-3">Typ</th><th className="pr-3">Name</th><th>Wert</th></tr>
                </thead>
                <tbody className="font-mono">
                  <tr><td className="pr-3">CNAME</td><td className="pr-3 break-all">{customDomain}</td><td className="break-all">{target}</td></tr>
                  <tr><td className="pr-3">TXT</td><td className="pr-3 break-all">{verifyRecordName(customDomain)}</td><td className="break-all">{verifyRecordValue(domainToken)}</td></tr>
                </tbody>
              </table>
            </div>
          )}
          {manager && (
            <div className="flex gap-2">
              {!domainVerifiedAt && (
                <ActionForm action={verifyCustomDomain}><SubmitButton className="btn-secondary" busy="Wird geprüft…">Prüfen</SubmitButton></ActionForm>
              )}
              <ConfirmButton
                action={removeCustomDomain}
                label="Entfernen"
                className="btn-secondary text-bad"
                title="Domain entfernen?"
                text="Links auf diese Adresse funktionieren danach nicht mehr."
                confirmLabel="Domain entfernen"
              />
            </div>
          )}
        </div>
      ) : manager ? (
        <ActionForm action={setCustomDomain} className="flex flex-wrap items-end gap-3">
          <div className="min-w-64 flex-1">
            <label className="label" htmlFor="domain">Domain</label>
            <input className="input" id="domain" name="domain" placeholder="termine.firma.de" required />
          </div>
          <SubmitButton className="btn-secondary">Hinzufügen</SubmitButton>
        </ActionForm>
      ) : (
        <p className="text-sm text-muted">Keine eigene Domain eingerichtet.</p>
      )}
    </section>
  );
}
