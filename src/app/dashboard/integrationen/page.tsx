import { db } from "@/lib/db";
import { appUrl } from "@/lib/appUrl";
import { dateFormat } from "@/lib/format";
import { canManage, requireMember } from "@/lib/session";
import { KEY_LIFETIMES, isExpired } from "@/lib/integrations/apiKeys";
import { WEBHOOK_EVENTS, WEBHOOK_EVENT_LABEL } from "@/lib/integrations/webhooks";
import { formatDate } from "@/lib/mail";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { Section } from "@/components/ui/Section";
import { WarmLink } from "@/components/ui/WarmLink";
import { getT, pageTitle } from "@/lib/teamLanguage";
import type { T } from "@/lib/texts/team";
import { ApiKeyForm } from "./ApiKeyForm";
import { EmbedCode } from "./EmbedCode";
import { providerFor } from "@/lib/calendar";
import { PROVIDER_LABEL } from "@/lib/calendarAccounts";
import { readableSecret } from "@/lib/security/crypto";
import { zoomEnabled } from "@/lib/zoom";
import { createWebhook, deleteApiKey, disconnectZoomAction, deleteWebhook, testWebhook, toggleWebhook } from "./actions";

export const generateMetadata = pageTitle("Integrationen", "Integrations");

const ApiLink = ({ t }: { t: T }) => <WarmLink href="/dashboard/integrationen/schnittstelle" className="link">{t("Anleitung zur Schnittstelle", "API guide")}</WarmLink>;

export default async function IntegrationsPage({ searchParams }: { searchParams: Promise<{ zoom?: string }> }) {
  const t = await getT();
  const { org, membership, user } = await requireMember();
  const dt = dateFormat(t.locale, { dateStyle: "short", timeStyle: "short", timeZone: user.timeZone });
  const { zoom: zoomStatus } = await searchParams;
  const [zoomConn, calendarProvider] = await Promise.all([
    db.zoomConnection.findUnique({ where: { userId: user.id }, select: { email: true, createdAt: true } }),
    providerFor(user.id),
  ]);
  const manager = canManage(membership.role);
  const [eventTypes, webhooks, apiKeys] = await Promise.all([
    db.eventType.findMany({ where: { organizationId: org.id, active: true }, orderBy: { createdAt: "asc" } }),
    manager
      ? db.webhook.findMany({
          where: { organizationId: org.id },
          include: { deliveries: { orderBy: { createdAt: "desc" }, take: 5 } },
          orderBy: { createdAt: "asc" },
        })
      : [],
    manager ? db.apiKey.findMany({ where: { organizationId: org.id }, orderBy: { createdAt: "asc" } }) : [],
  ]);
  const base = appUrl();

  return (
    <div className="space-y-8">
      <h1 className="page-title">{t("Integrationen", "Integrations")}</h1>

      <Section title={t("Videokonferenz", "Video calls")} text={t("Den Dienst wählst du pro Meeting-Typ unter „Ort“. Der Link entsteht bei jeder Buchung von selbst, wenn dein Konto verbunden ist.", "You choose the service for each meeting type under “Location”. The link is created automatically for each booking if your account is connected.")}>
        {zoomStatus === "verbunden" && <p className="text-sm text-good">{t("Zoom ist jetzt verbunden.", "Zoom is now connected.")}</p>}
        {zoomStatus === "fehler" && <p className="text-sm text-bad">{t("Zoom konnte nicht verbunden werden. Bitte erneut versuchen.", "Zoom could not be connected. Please try again.")}</p>}
        <div className="grid gap-3 xl:grid-cols-3">
          <div className="rounded-lg border border-line p-4">
            <p className="font-medium">{t("Google Meet", "Google Meet")}</p>
            <p className="mt-1 text-sm text-soft">
              {calendarProvider === "google" ? t("Aktiv über deinen Google Kalender.", "Active through your Google calendar.") : t("Nur für Gastgeber mit Google Kalender.", "Only for hosts with Google Calendar.")}
            </p>
          </div>
          <div className="rounded-lg border border-line p-4">
            <p className="font-medium">{t("Microsoft Teams", "Microsoft Teams")}</p>
            <p className="mt-1 text-sm text-soft">
              {calendarProvider === "microsoft"
                ? t("Aktiv über dein Microsoft-365-Konto.", "Active through your Microsoft 365 account.")
                : t("Automatisch nur mit Microsoft-365-Anmeldung. Sonst wird der feste Teams-Link aus dem Meeting-Typ verwendet.", "Automatic only when signed in with Microsoft 365. Otherwise, the fixed Teams link from the meeting type is used.")}
            </p>
          </div>
          <div className="rounded-lg border border-line p-4">
            <p className="font-medium">{t("Zoom", "Zoom")}</p>
            {zoomConn ? (
              <div className="mt-1 space-y-2 text-sm text-soft">
                <p>{t("Verbunden", "Connected")}{zoomConn.email ? t(` als ${zoomConn.email}`, ` as ${zoomConn.email}`) : ""}.</p>
                <ActionForm action={disconnectZoomAction}>
                  <SubmitButton className="btn-secondary">{t("Trennen", "Disconnect")}</SubmitButton>
                </ActionForm>
              </div>
            ) : zoomEnabled() ? (
              <div className="mt-1 space-y-2 text-sm text-soft">
                <p>{t("Nicht verbunden. Ohne Verbindung wird der feste Zoom-Link aus dem Meeting-Typ verwendet.", "Not connected. Without a connection, the fixed Zoom link from the meeting type is used.")}</p>
                {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- API-Route, braucht vollen Seitenwechsel */}
                <a className="btn inline-block text-sm" href="/api/integrations/zoom/connect">{t("Zoom verbinden", "Connect Zoom")}</a>
              </div>
            ) : (
              <p className="mt-1 text-sm text-soft">
                {t("Auf diesem Server nicht eingerichtet (ZOOM_CLIENT_ID fehlt). Ein fester Zoom-Link im Meeting-Typ funktioniert trotzdem.", "Not set up on this server (ZOOM_CLIENT_ID is missing). A fixed Zoom link in the meeting type still works.")}
              </p>
            )}
          </div>
        </div>
        <p className="text-xs text-muted">{t("Dein Kalender: ", "Your calendar: ")}{t(PROVIDER_LABEL[calendarProvider])}</p>
      </Section>

      <Section title={t("Eigene Webseite", "Your own website")} text={t("Den Code in die Webseite kopieren, fertig. Die Höhe passt sich von selbst an.", "Copy the code into your website, and that’s it. The height adjusts automatically.")}>
        <EmbedCode base={base} orgSlug={org.slug} events={eventTypes.map(({ slug, title }) => ({ slug, title }))} />
      </Section>

      {!manager ? (
        <p className="text-sm text-muted">{t("Webhooks und API-Schlüssel können nur Inhaber und Admins verwalten.", "Only owners and admins can manage webhooks and API keys.")}</p>
      ) : (
        <>
          <Section title={t("Webhooks", "Webhooks")} text={t("Meldet jede Buchung sofort an andere Programme, z.B. an ein CRM, Zapier oder n8n.", "Reports every booking to other programs immediately, e.g. to a CRM, Zapier or n8n.")}>
            {webhooks.map((h) => (
              <div key={h.id} className="rounded-lg border border-line p-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-medium break-all">{h.url}</p>
                    <p className="text-muted">
                      {h.events.map((e) => t(WEBHOOK_EVENT_LABEL[e as keyof typeof WEBHOOK_EVENT_LABEL]) ?? e).join(" · ")}
                      {!h.active && t(" · pausiert", " · paused")}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <ActionForm action={testWebhook.bind(null, h.id)}><SubmitButton className="btn-secondary">{t("Testen", "Test")}</SubmitButton></ActionForm>
                    <ActionForm action={toggleWebhook.bind(null, h.id)} hideMessage>
                      <SubmitButton className="btn-secondary">{h.active ? t("Pausieren", "Pause") : t("Aktivieren", "Activate")}</SubmitButton>
                    </ActionForm>
                    <ConfirmButton
                      action={deleteWebhook.bind(null, h.id)}
                      label={t("Löschen", "Delete")}
                      className="btn-secondary text-bad"
                      title={t("Webhook löschen?", "Delete webhook?")}
                      text={t(`An ${h.url} werden dann keine Ereignisse mehr geschickt.`, `No more events will be sent to ${h.url}.`)}
                      confirmLabel={t("Webhook löschen", "Delete webhook")}
                    />
                  </div>
                </div>
                <details className="mt-2">
                  <summary className="cursor-pointer text-muted">{t("Geheimnis und letzte Aufrufe", "Secret and recent calls")}</summary>
                  <code className="mt-2 block break-all rounded bg-raised p-2 text-xs">{readableSecret(h.secret) ?? t("nicht mehr lesbar, bitte den Webhook neu anlegen", "can no longer be read, please create the webhook again")}</code>
                  <ul className="mt-2 space-y-1 text-xs text-soft">
                    {h.deliveries.length === 0 && <li>{t("Noch keine Aufrufe.", "No calls yet.")}</li>}
                    {h.deliveries.map((d) => (
                      <li key={d.id}>
                        <span className={d.error ? "text-bad" : "text-good"}>{d.error ? t("Fehler", "Error") : "OK"}</span> {dt.format(d.createdAt)} · {d.event} · {d.statusCode ?? "-"} {d.error ?? ""}
                      </li>
                    ))}
                  </ul>
                </details>
              </div>
            ))}
            <ActionForm action={createWebhook} resetOnSuccess className="space-y-3 rounded-lg border border-dashed border-line-strong p-4">
              <div>
                <label className="label" htmlFor="hookUrl">{t("Neue Webhook-Adresse", "New webhook address")}</label>
                <input className="input" id="hookUrl" name="url" type="url" placeholder="https://example.com/webhooks/termine" required />
              </div>
              <div className="flex flex-wrap gap-4">
                {WEBHOOK_EVENTS.map((e) => (
                  <label key={e} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="events" value={e} defaultChecked={e !== "negotiation.approval_requested"} />
                    {t(WEBHOOK_EVENT_LABEL[e])}
                  </label>
                ))}
              </div>
              <SubmitButton className="btn-secondary">{t("Hinzufügen", "Add")}</SubmitButton>
            </ActionForm>
            <p className="hint">{t("Was in den Nachrichten steht und wie du prüfst, dass sie echt sind, erklärt die ", "What the messages contain and how you can check that they are genuine is explained in the ")}<ApiLink t={t} />.</p>
          </Section>

          <Section id="schluessel" title={t("API-Schlüssel", "API keys")} text={t("Damit lesen, buchen und ändern eigene Programme Termine.", "With these, your own programs can read, book and change appointments.")}>
            <p className="text-sm text-soft">{t("Alle Befehle zum Kopieren, auch für n8n, stehen in der ", "All commands ready to copy, also for n8n, are in the ")}<ApiLink t={t} />.</p>
            {apiKeys.length > 0 && (
              <ul className="divide-y divide-line text-sm">
                {apiKeys.map((k) => (
                  <li key={k.id} className="flex items-center justify-between gap-3 py-2">
                    <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="font-medium [overflow-wrap:anywhere]">{k.name}</span>
                      <code className="text-muted">{k.prefix}…</code>
                      {k.readOnly && <span className="badge bg-raised text-soft">{t("nur lesen", "read only")}</span>}
                      {isExpired(k) && <span className="badge bg-bad-wash text-bad">{t("abgelaufen", "expired")}</span>}
                      <span className="text-xs text-muted">
                        {k.lastUsedAt ? t(`zuletzt genutzt ${dt.format(k.lastUsedAt)}`, `last used ${dt.format(k.lastUsedAt)}`) : t("noch nie genutzt", "never used")}
                        {k.expiresAt && t(` · ${isExpired(k) ? "galt" : "gilt"} bis ${formatDate(k.expiresAt, user.timeZone, t.locale)}`, ` · ${isExpired(k) ? "was valid" : "valid"} until ${formatDate(k.expiresAt, user.timeZone, t.locale)}`)}
                      </span>
                    </span>
                    <ConfirmButton
                      action={deleteApiKey.bind(null, k.id)}
                      label={t("Widerrufen", "Revoke")}
                      className="btn-secondary btn-sm text-bad"
                      title={t(`Schlüssel „${k.name}“ widerrufen?`, `Revoke key “${k.name}”?`)}
                      text={t("Anwendungen mit diesem Schlüssel haben sofort keinen Zugriff mehr.", "Programs using this key will lose access immediately.")}
                      confirmLabel={t("Schlüssel widerrufen", "Revoke key")}
                    />
                  </li>
                ))}
              </ul>
            )}
            <ApiKeyForm lifetimes={KEY_LIFETIMES} />
          </Section>
        </>
      )}
    </div>
  );
}
