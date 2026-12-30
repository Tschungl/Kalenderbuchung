"use client";

import { useActionState } from "react";
import { CopyButton } from "@/components/ui/CopyButton";
import { Switch } from "@/components/ui/Switch";
import { createApiKey, type NewKeyState } from "./actions";

export function ApiKeyForm() {
  const [state, action, pending] = useActionState<NewKeyState, FormData>(createApiKey, {});
  return (
    <div className="space-y-3">
      <form action={action} className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-56 flex-1">
            <label className="label" htmlFor="keyName">Neuer Schlüssel</label>
            <input className="input" id="keyName" name="name" placeholder="z.B. CRM-Anbindung" maxLength={80} required />
          </div>
          <button className="btn-secondary" disabled={pending}>{pending ? "Wird erzeugt…" : "Erzeugen"}</button>
        </div>
        <Switch name="readOnly" label="Darf nur lesen" hint="Für Auswertungen und Anzeigen. Damit lässt sich nichts buchen, ändern oder absagen." />
      </form>
      {state.error && <p role="alert" className="text-sm text-bad">{state.error}</p>}
      {state.key && (
        <div role="status" className="space-y-2 rounded-lg border border-sun bg-warn-wash p-3 text-sm">
          <p className="font-medium">Jetzt kopieren: Der Schlüssel wird nur dieses eine Mal angezeigt.</p>
          <code className="block break-all rounded bg-surface p-2 text-xs">{state.key}</code>
          <CopyButton value={state.key} label="Schlüssel kopieren" />
        </div>
      )}
    </div>
  );
}
