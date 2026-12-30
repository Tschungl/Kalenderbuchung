import { db } from "@/lib/db";
import { appUrl } from "@/lib/appUrl";
import { canManage, requireMember } from "@/lib/session";
import { KEY_LIFETIMES, isExpired } from "@/lib/integrations/apiKeys";
import { WEBHOOK_EVENTS, WEBHOOK_EVENT_LABEL } from "@/lib/integrations/webhooks";
import { formatDate } from "@/lib/mail";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { Section } from "@/components/ui/Section";
import { WarmLink } from "@/components/ui/WarmLink";
import { ApiKeyForm } from "./ApiKeyForm";
import { EmbedCode } from "./EmbedCode";
import { providerFor } from "@/lib/calendar";
import { PROVIDER_LABEL } from "@/lib/calendarAccounts";
import { readableSecret } from "@/lib/security/crypto";
import { zoomEnabled } from "@/lib/zoom";
import { createWebhook, deleteApiKey, disconnectZoomAction, deleteWebhook, testWebhook, toggleWebhook } from "./actions";

const dt = new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" });

export const metadata = { title: "Integrationen" };

const ApiLink = () => <WarmLink href="/dashboard/integrationen/schnittstelle" className="link">Anleitung zur Schnittstelle</WarmLink>;

export default async function IntegrationsPage({ searchParams }: { searchParams: Promise<{ zoom?: string }> }) {
  const { org, membership, user } = await requireMember();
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
      <h1 className="page-title">Integrationen</h1>

      <Section title="Videokonferenz" text="Den Dienst wählst du pro Meeting-Typ unter „Ort“. Der Link entsteht bei jeder Buchung von selbst, wenn dein Konto verbunden ist.">
        {zoomStatus === "verbunden" && <p className="text-sm text-good">Zoom ist jetzt verbunden.</p>}
        {zoomStatus === "fehler" && <p className="text-sm text-bad">Zoom konnte nicht verbunden werden. Bitte erneut versuchen.</p>}
        <div className="grid gap-3 xl:grid-cols-3">
          <div className="rounded-lg border border-line p-4">
            <p className="font-medium">Google Meet</p>
            <p className="mt-1 text-sm text-soft">
              {calendarProvider === "google" ? "Aktiv über deinen Google Kalender." : "Nur für Gastgeber mit Google Kalender."}
            </p>
          </div>
          <div className="rounded-lg border border-line p-4">
            <p className="font-medium">Microsoft Teams</p>
            <p className="mt-1 text-sm text-soft">
              {calendarProvider === "microsoft"
                ? "Aktiv über dein Microsoft-365-Konto."
                : "Automatisch nur mit Microsoft-365-Anmeldung. Sonst wird der feste Teams-Link aus dem Meeting-Typ verwendet."}
            </p>
          </div>
          <div className="rounded-lg border border-line p-4">
            <p className="font-medium">Zoom</p>
            {zoomConn ? (
              <div className="mt-1 space-y-2 text-sm text-soft">
                <p>Verbunden{zoomConn.email ? ` als ${zoomConn.email}` : ""}.</p>
                <ActionForm action={disconnectZoomAction}>
                  <SubmitButton className="btn-secondary">Trennen</SubmitButton>
                </ActionForm>
              </div>
            ) : zoomEnabled() ? (
              <div className="mt-1 space-y-2 text-sm text-soft">
                <p>Nicht verbunden. Ohne Verbindung wird der feste Zoom-Link aus dem Meeting-Typ verwendet.</p>
                {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- API-Route, braucht vollen Seitenwechsel */}
                <a className="btn inline-block text-sm" href="/api/integrations/zoom/connect">Zoom verbinden</a>
              </div>
            ) : (
              <p className="mt-1 text-sm text-soft">
                Auf diesem Server nicht eingerichtet (ZOOM_CLIENT_ID fehlt). Ein fester Zoom-Link im Meeting-Typ funktioniert trotzdem.
              </p>
            )}
          </div>
        </div>
        <p className="text-xs text-muted">Dein Kalender: {PROVIDER_LABEL[calendarProvider]}</p>
      </Section>

      <Section title="Eigene Webseite" text="Den Code in die Webseite kopieren, fertig. Die Höhe passt sich von selbst an.">
        <EmbedCode base={base} orgSlug={org.slug} events={eventTypes.map(({ slug, title }) => ({ slug, title }))} />
      </Section>

      {!manager ? (
        <p className="text-sm text-muted">Webhooks und API-Schlüssel können nur Inhaber und Admins verwalten.</p>
      ) : (
        <>
          <Section title="Webhooks" text="Meldet jede Buchung sofort an andere Programme, z.B. an ein CRM, Zapier oder n8n.">
            {webhooks.map((h) => (
              <div key={h.id} className="rounded-lg border border-line p-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-medium break-all">{h.url}</p>
                    <p className="text-muted">
                      {h.events.map((e) => WEBHOOK_EVENT_LABEL[e as keyof typeof WEBHOOK_EVENT_LABEL] ?? e).join(" · ")}
                      {!h.active && " · pausiert"}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <ActionForm action={testWebhook.bind(null, h.id)}><SubmitButton className="btn-secondary">Testen</SubmitButton></ActionForm>
                    <ActionForm action={toggleWebhook.bind(null, h.id)} hideMessage>
                      <SubmitButton className="btn-secondary">{h.active ? "Pausieren" : "Aktivieren"}</SubmitButton>
                    </ActionForm>
                    <ConfirmButton
                      action={deleteWebhook.bind(null, h.id)}
                      label="Löschen"
                      className="btn-secondary text-bad"
                      title="Webhook löschen?"
                      text={`An ${h.url} werden dann keine Ereignisse mehr geschickt.`}
                      confirmLabel="Webhook löschen"
                    />
                  </div>
                </div>
                <details className="mt-2">
                  <summary className="cursor-pointer text-muted">Geheimnis und letzte Aufrufe</summary>
                  <code className="mt-2 block break-all rounded bg-raised p-2 text-xs">{readableSecret(h.secret) ?? "nicht mehr lesbar, bitte den Webhook neu anlegen"}</code>
                  <ul className="mt-2 space-y-1 text-xs text-soft">
                    {h.deliveries.length === 0 && <li>Noch keine Aufrufe.</li>}
                    {h.deliveries.map((d) => (
                      <li key={d.id}>
                        <span className={d.error ? "text-bad" : "text-good"}>{d.error ? "Fehler" : "OK"}</span> {dt.format(d.createdAt)} · {d.event} · {d.statusCode ?? "-"} {d.error ?? ""}
                      </li>
                    ))}
                  </ul>
                </details>
              </div>
            ))}
            <ActionForm action={createWebhook} resetOnSuccess className="space-y-3 rounded-lg border border-dashed border-line-strong p-4">
              <div>
                <label className="label" htmlFor="hookUrl">Neue Webhook-Adresse</label>
                <input className="input" id="hookUrl" name="url" type="url" placeholder="https://example.com/webhooks/termine" required />
              </div>
              <div className="flex flex-wrap gap-4">
                {WEBHOOK_EVENTS.map((e) => (
                  <label key={e} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="events" value={e} defaultChecked={e !== "negotiation.approval_requested"} />
                    {WEBHOOK_EVENT_LABEL[e]}
                  </label>
                ))}
              </div>
              <SubmitButton className="btn-secondary">Hinzufügen</SubmitButton>
            </ActionForm>
            <p className="hint">Was in den Nachrichten steht und wie du prüfst, dass sie echt sind, erklärt die <ApiLink />.</p>
          </Section>

          <Section id="schluessel" title="API-Schlüssel" text="Damit lesen, buchen und ändern eigene Programme Termine.">
            <p className="text-sm text-soft">Alle Befehle zum Kopieren, auch für n8n, stehen in der <ApiLink />.</p>
            {apiKeys.length > 0 && (
              <ul className="divide-y divide-line text-sm">
                {apiKeys.map((k) => (
                  <li key={k.id} className="flex items-center justify-between gap-3 py-2">
                    <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="font-medium [overflow-wrap:anywhere]">{k.name}</span>
                      <code className="text-muted">{k.prefix}…</code>
                      {k.readOnly && <span className="badge bg-raised text-soft">nur lesen</span>}
                      {isExpired(k) && <span className="badge bg-bad-wash text-bad">abgelaufen</span>}
                      <span className="text-xs text-muted">
                        {k.lastUsedAt ? `zuletzt genutzt ${dt.format(k.lastUsedAt)}` : "noch nie genutzt"}
                        {k.expiresAt && ` · ${isExpired(k) ? "galt" : "gilt"} bis ${formatDate(k.expiresAt, user.timeZone)}`}
                      </span>
                    </span>
                    <ConfirmButton
                      action={deleteApiKey.bind(null, k.id)}
                      label="Widerrufen"
                      className="btn-secondary btn-sm text-bad"
                      title={`Schlüssel „${k.name}“ widerrufen?`}
                      text="Anwendungen mit diesem Schlüssel haben sofort keinen Zugriff mehr."
                      confirmLabel="Schlüssel widerrufen"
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
