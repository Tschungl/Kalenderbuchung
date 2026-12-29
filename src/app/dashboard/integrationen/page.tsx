import { db } from "@/lib/db";
import { appUrl } from "@/lib/booking";
import { canManage, requireMember } from "@/lib/session";
import { WEBHOOK_EVENTS, WEBHOOK_EVENT_LABEL } from "@/lib/integrations/webhooks";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { ApiKeyForm } from "./ApiKeyForm";
import { CopyField } from "./CopyField";
import { PROVIDER_LABEL, providerFor } from "@/lib/calendar";
import { readableSecret } from "@/lib/security/crypto";
import { zoomEnabled } from "@/lib/zoom";
import { createWebhook, deleteApiKey, disconnectZoomAction, deleteWebhook, saveReminders, testWebhook, toggleWebhook } from "./actions";

const REMINDER_CHOICES = [10080, 2880, 1440, 240, 120, 60, 30, 15];
function offsetLabel(min: number) {
  if (min % 1440 === 0) return min === 1440 ? "1 Tag" : `${min / 1440} Tage`;
  if (min % 60 === 0) return min === 60 ? "1 Stunde" : `${min / 60} Stunden`;
  return `${min} Minuten`;
}
const dt = new Intl.DateTimeFormat("de-DE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Berlin" });

export const metadata = { title: "Integrationen" };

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
  const firstEvent = eventTypes[0]?.slug ?? "meeting-typ";
  const scriptSnippet = `<div data-kalender="${org.slug}/${firstEvent}"></div>\n<script src="${base}/embed.js" async></script>`;
  const iframeSnippet = `<iframe src="${base}/embed/${org.slug}/${firstEvent}" style="width:100%;min-height:700px;border:0" loading="lazy"></iframe>`;
  const buttonSnippet = `<a href="${base}/${org.slug}/${firstEvent}" data-kalender-popup>Termin buchen</a>\n<script src="${base}/embed.js" async></script>`;

  return (
    <div className="space-y-8">
      <h1 className="page-title">Integrationen</h1>

      <section className="card space-y-4">
        <div>
          <h2 className="section-title">Videokonferenz</h2>
          <p className="text-sm text-soft">
            Pro Meeting-Typ wählst du unter „Ort“ Google Meet, Microsoft Teams oder Zoom. Der Link wird bei jeder Buchung
            automatisch erzeugt, wenn dein Konto verbunden ist.
          </p>
        </div>
        {zoomStatus === "verbunden" && <p className="text-sm text-good">Zoom ist jetzt verbunden.</p>}
        {zoomStatus === "fehler" && <p className="text-sm text-bad">Zoom konnte nicht verbunden werden. Bitte erneut versuchen.</p>}
        <div className="grid gap-4 md:grid-cols-3">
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
      </section>

      <section className="card space-y-4">
        <div>
          <h2 className="section-title">Auf der eigenen Webseite einbinden</h2>
          <p className="text-sm text-soft">
            Einfach den Code in die Webseite kopieren. Die Höhe passt sich automatisch an. Den Meeting-Typ im Code bei Bedarf
            austauschen{eventTypes.length > 1 ? `: ${eventTypes.map((e) => e.slug).join(", ")}` : ""}.
          </p>
        </div>
        <div className="grid gap-6 lg:grid-cols-3">
          <div>
            <p className="label">Eingebettet (empfohlen)</p>
            <CopyField value={scriptSnippet} />
          </div>
          <div>
            <p className="label">Als Button mit Popup</p>
            <CopyField value={buttonSnippet} />
          </div>
          <div>
            <p className="label">Reiner iframe</p>
            <CopyField value={iframeSnippet} rows={4} />
          </div>
        </div>
      </section>

      <section className="card space-y-4">
        <div>
          <h2 className="section-title">Erinnerungen</h2>
          <p className="text-sm text-soft">E-Mail an Kunden, Gäste und Gastgeber vor dem Termin.</p>
        </div>
        <ActionForm action={saveReminders} className="space-y-3">
          <fieldset disabled={!manager} className="flex flex-wrap gap-4">
            {REMINDER_CHOICES.map((m) => (
              <label key={m} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="reminder" value={m} defaultChecked={org.reminderOffsetsMin.includes(m)} />
                {offsetLabel(m)} vorher
              </label>
            ))}
          </fieldset>
          {manager && <SubmitButton className="btn-secondary">Speichern</SubmitButton>}
        </ActionForm>
      </section>

      {!manager ? (
        <p className="text-sm text-muted">Webhooks und API-Schlüssel können nur Inhaber und Admins verwalten.</p>
      ) : (
        <>
          <section className="card space-y-4">
            <div>
              <h2 className="section-title">Webhooks</h2>
              <p className="text-sm text-soft">
                Bei jedem Ereignis schicken wir ein signiertes JSON per POST an deine Adresse, z.B. für CRM, Zapier oder n8n.
                Prüfen: HMAC-SHA256 über <code>{"<t>.<body>"}</code> mit dem Geheimnis, verglichen mit <code>v1</code> im
                Header <code>X-Kalender-Signature</code>.
              </p>
            </div>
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
          </section>

          <section className="card space-y-4">
            <div>
              <h2 className="section-title">API-Schlüssel</h2>
              <p className="text-sm text-soft">
                Für die REST-API unter <code>{base}/api/v1</code>: Meeting-Typen, freie Zeiten, Buchungen lesen, anlegen und
                absagen. Aufruf mit <code>Authorization: Bearer kb_…</code>.
              </p>
            </div>
            {apiKeys.length > 0 && (
              <ul className="divide-y divide-line text-sm">
                {apiKeys.map((k) => (
                  <li key={k.id} className="flex items-center justify-between py-2">
                    <span>
                      <span className="font-medium">{k.name}</span>{" "}
                      <code className="text-muted">{k.prefix}…</code>
                      <span className="ml-2 text-xs text-muted">
                        {k.lastUsedAt ? `zuletzt genutzt ${dt.format(k.lastUsedAt)}` : "noch nie genutzt"}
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
            <ApiKeyForm />
          </section>
        </>
      )}
    </div>
  );
}
