"use client";

import { useActionState } from "react";
import { useT } from "@/components/TeamLanguage";
import { CopyButton } from "@/components/ui/CopyButton";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import type { Both } from "@/lib/texts/team";
import { createApiKey, type NewKeyState } from "./actions";

/** `lifetimes`: Tage und wie sie heißen, siehe KEY_LIFETIMES */
export function ApiKeyForm({ lifetimes }: { lifetimes: Record<string, Both> }) {
  const t = useT();
  const [state, action, pending] = useActionState<NewKeyState, FormData>(createApiKey, {});
  return (
    <div className="space-y-3">
      <form action={action} className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-56 flex-1">
            <label className="label" htmlFor="keyName">{t("Neuer Schlüssel", "New key")}</label>
            <input className="input" id="keyName" name="name" placeholder={t("z.B. CRM-Anbindung", "e.g. CRM connection")} maxLength={80} required />
          </div>
          <div>
            <label className="label" htmlFor="keyDays">{t("Gilt", "Valid")}</label>
            <Select id="keyDays" name="days" className="w-40">
              <option value="">{t("unbegrenzt", "indefinitely")}</option>
              {Object.entries(lifetimes).map(([days, label]) => <option key={days} value={days}>{t(label)}</option>)}
            </Select>
          </div>
          <button className="btn-secondary" disabled={pending}>{pending ? t("Wird erzeugt…", "Creating…") : t("Erzeugen", "Create")}</button>
        </div>
        <p className="hint">{t("Läuft ein Schlüssel ab, bekommst du eine Woche vorher eine Mail.", "You will receive an email one week before a key expires.")}</p>
        <Switch name="readOnly" label={t("Darf nur lesen", "Read only")} hint={t("Für Auswertungen und Anzeigen. Damit lässt sich nichts buchen, ändern oder absagen.", "For reports and displays. It can’t book, change or cancel anything.")} />
      </form>
      {state.error && <p role="alert" className="text-sm text-bad">{state.error}</p>}
      {state.key && (
        <div role="status" className="space-y-2 rounded-lg border border-sun bg-warn-wash p-3 text-sm">
          <p className="font-medium">{t("Jetzt kopieren: Der Schlüssel wird nur dieses eine Mal angezeigt.", "Copy it now: the key is only shown this once.")}</p>
          <code className="block break-all rounded bg-surface p-2 text-xs">{state.key}</code>
          <CopyButton value={state.key} label={t("Schlüssel kopieren", "Copy key")} />
        </div>
      )}
    </div>
  );
}
