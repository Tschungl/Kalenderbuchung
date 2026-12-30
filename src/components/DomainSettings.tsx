import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { Section } from "@/components/ui/Section";
import { appHost } from "@/lib/appUrl";
import { verifyRecordName, verifyRecordValue } from "@/lib/domains";
import { removeCustomDomain, setCustomDomain, verifyCustomDomain } from "@/app/dashboard/settings/actions";
import { getT } from "@/lib/teamLanguage";

type Props = { customDomain: string | null; domainToken: string; domainVerifiedAt: Date | null; manager: boolean };

export async function DomainSettings({ customDomain, domainToken, domainVerifiedAt, manager }: Props) {
  const t = await getT();
  const target = appHost().replace(/:\d+$/, "");
  return (
    <Section title={t("Eigene Domain", "Your own domain")} text={t("Die Buchungsseite unter einer eigenen Adresse. Die Verschlüsselung (HTTPS) richtet sich von selbst ein.", "The booking page at your own address. Encryption (HTTPS) is set up automatically.")}>
      {customDomain ? (
        <div className="space-y-3 text-sm">
          <p>
            <span className="font-semibold">{customDomain}</span>{" "}
            {domainVerifiedAt ? (
              <span className="badge ml-1 bg-good-wash text-good">{t("aktiv", "active")}</span>
            ) : (
              <span className="badge ml-1 bg-warn-wash text-warn">{t("wartet auf DNS-Einträge", "waiting for DNS records")}</span>
            )}
          </p>
          {!domainVerifiedAt && (
            <div className="space-y-2 rounded-lg bg-raised p-3">
              <p>{t("Beim Domain-Anbieter zwei Einträge anlegen, dann auf „Prüfen“ klicken:", "Create two records with your domain provider, then click “Check”:")}</p>
              <table className="w-full text-left text-xs">
                <thead className="text-muted">
                  <tr><th className="pr-3">{t("Typ", "Type")}</th><th className="pr-3">{t("Name", "Name")}</th><th>{t("Wert", "Value")}</th></tr>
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
                <ActionForm action={verifyCustomDomain}><SubmitButton className="btn-secondary" busy={t("Wird geprüft…", "Checking…")}>{t("Prüfen", "Check")}</SubmitButton></ActionForm>
              )}
              <ConfirmButton
                action={removeCustomDomain}
                label={t("Entfernen", "Remove")}
                className="btn-secondary text-bad"
                title={t("Domain entfernen?", "Remove domain?")}
                text={t("Links auf diese Adresse funktionieren danach nicht mehr.", "Links to this address will stop working.")}
                confirmLabel={t("Domain entfernen", "Remove domain")}
              />
            </div>
          )}
        </div>
      ) : manager ? (
        <ActionForm action={setCustomDomain} className="flex flex-wrap items-end gap-3">
          <div className="min-w-64 flex-1">
            <label className="label" htmlFor="domain">{t("Domain", "Domain")}</label>
            <input className="input" id="domain" name="domain" placeholder={t("termine.firma.de", "book.company.com")} required />
          </div>
          <SubmitButton className="btn-secondary">{t("Hinzufügen", "Add")}</SubmitButton>
        </ActionForm>
      ) : (
        <p className="text-sm text-muted">{t("Keine eigene Domain eingerichtet.", "No custom domain set up.")}</p>
      )}
    </Section>
  );
}
