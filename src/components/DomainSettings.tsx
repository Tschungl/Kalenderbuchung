import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { Section } from "@/components/ui/Section";
import { appHost } from "@/lib/appUrl";
import { verifyRecordName, verifyRecordValue } from "@/lib/domains";
import { removeCustomDomain, setCustomDomain, verifyCustomDomain } from "@/app/dashboard/settings/actions";

type Props = { customDomain: string | null; domainToken: string; domainVerifiedAt: Date | null; manager: boolean };

export function DomainSettings({ customDomain, domainToken, domainVerifiedAt, manager }: Props) {
  const target = appHost().replace(/:\d+$/, "");
  return (
    <Section title="Eigene Domain" text="Die Buchungsseite unter einer eigenen Adresse. Die Verschlüsselung (HTTPS) richtet sich von selbst ein.">
      {customDomain ? (
        <div className="space-y-3 text-sm">
          <p>
            <span className="font-semibold">{customDomain}</span>{" "}
            {domainVerifiedAt ? (
              <span className="badge ml-1 bg-good-wash text-good">aktiv</span>
            ) : (
              <span className="badge ml-1 bg-warn-wash text-warn">wartet auf DNS-Einträge</span>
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
    </Section>
  );
}
