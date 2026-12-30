"use client";

import { useState } from "react";
import { connectCalendar, disconnectCalendar, saveCalendars } from "@/app/dashboard/availability/actions";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { Icon } from "@/components/ui/Icon";
import { Menu } from "@/components/ui/Menu";
import { Select } from "@/components/ui/Select";
import { useEarlyInput } from "@/components/ui/useEarlyInput";
import type { AccountCalendars } from "@/lib/calendar";
import { PRIMARY, PROVIDER_LABEL, type CalendarProvider } from "@/lib/calendarAccounts";
import { problemText } from "@/lib/calendarProblems";

/** So viele Kalender stehen gleich da, der Rest auf Wunsch */
const SHOWN = 6;

type Target = { accountId: string; calendarId: string };
const isSame = (a: Target | null, accountId: string, calendarId: string) => a?.accountId === accountId && a.calendarId === calendarId;

export function CalendarForm({ accounts, target: savedTarget, microsoft }: { accounts: AccountCalendars[]; target: Target | null; microsoft: boolean }) {
  const [busy, setBusy] = useState(() => Object.fromEntries(accounts.map((a) => [a.id, a.busy])));
  const [target, setTarget] = useState(savedTarget);
  const fields = useEarlyInput<HTMLDivElement>();
  const toggle = (accountId: string, id: string, on: boolean) =>
    setBusy((all) => ({ ...all, [accountId]: on ? [...(all[accountId] ?? []), id] : (all[accountId] ?? []).filter((x) => x !== id) }));
  const nameOf = (a: AccountCalendars) => (a.email ? `${PROVIDER_LABEL[a.provider]}, ${a.email}` : PROVIDER_LABEL[a.provider]);

  return (
    <div ref={fields} className="space-y-6">
      {accounts.map((account) => (
        <Account key={account.id} account={account} name={nameOf(account)} removable={accounts.length > 1}>
          <CalendarList account={account} busy={busy[account.id] ?? []} target={target} onToggle={(id, on) => toggle(account.id, id, on)} />
        </Account>
      ))}

      <div className="max-w-md">
        <label className="label" htmlFor="target">Neue Termine eintragen in</label>
        <Select id="target" value={JSON.stringify([target?.accountId, target?.calendarId])} onChange={(e) => {
          const [accountId, calendarId] = JSON.parse(e.target.value);
          setTarget({ accountId, calendarId });
        }}>
          {accounts.map((account) => {
            const writable = account.calendars?.filter((c) => c.writable) ?? [];
            // Lässt sich die Liste gerade nicht laden, bleibt die bisherige Wahl stehen
            const missing = target?.accountId === account.id && !writable.some((c) => c.id === target.calendarId);
            const options = [...(missing ? [{ id: target.calendarId, name: "Bisheriger Kalender" }] : []), ...writable].map((c) => (
              <option key={c.id} value={JSON.stringify([account.id, c.id])}>{c.name}</option>
            ));
            return accounts.length > 1 ? <optgroup key={account.id} label={nameOf(account)}>{options}</optgroup> : options;
          })}
        </Select>
        {accounts.length > 1 && <p className="hint">Konto: {accounts.filter((a) => a.id === target?.accountId).map(nameOf)}</p>}
      </div>

      <ActionForm action={saveCalendars} className="flex flex-wrap items-center gap-3">
        <input type="hidden" name="choice" value={JSON.stringify({ busy, target })} />
        <SubmitButton className="btn-secondary" busy="Wird geprüft…">Kalender speichern</SubmitButton>
      </ActionForm>

      <div className="space-y-3 border-t border-line pt-5">
        <div className="flex flex-wrap gap-2">
          <ConnectButton provider="google" email={null}>Weiteren Google Kalender verbinden</ConnectButton>
          {microsoft && <ConnectButton provider="microsoft" email={null}>Outlook verbinden</ConnectButton>}
        </div>
        <p className="hint">Mit jedem verbundenen Konto kannst du dich auch anmelden.</p>
      </div>
    </div>
  );
}

function ConnectButton({ provider, email, icon = "plus", className = "btn-secondary btn-sm", children }: { provider: CalendarProvider; email: string | null; icon?: "plus" | "repeat"; className?: string; children: React.ReactNode }) {
  return (
    <form action={connectCalendar.bind(null, provider, email)}>
      <button className={className}>
        <Icon name={icon} className="h-4 w-4" />
        {children}
      </button>
    </form>
  );
}

function Account({ account, name, removable, children }: { account: AccountCalendars; name: string; removable: boolean; children: React.ReactNode }) {
  return (
    <section aria-label={name} className="rounded-xl border border-line">
      <header className="flex items-center gap-3 border-b border-line py-2 pl-4 pr-2">
        <Icon name="calendar" className="h-5 w-5 shrink-0 text-muted" />
        <p className="min-w-0 flex-1 text-sm">
          <span className="font-semibold">{PROVIDER_LABEL[account.provider]}</span>
          {account.email && <span className="block text-muted [overflow-wrap:anywhere]">{account.email}</span>}
        </p>
        <Menu label={`Weitere Aktionen für ${name}`}>
          <ConnectButton provider={account.provider} email={account.email} icon="repeat" className="menu-item">Neu verbinden</ConnectButton>
          {removable && (
            <ConfirmButton
              action={disconnectCalendar.bind(null, account.id)}
              label="Trennen"
              icon="close"
              className="menu-item text-bad"
              title="Dieses Konto trennen?"
              text="Termine in seinen Kalendern zählen dann nicht mehr als belegt, und du kannst dich damit nicht mehr anmelden. Schon gebuchte Termine bleiben dort stehen. Wird so ein Termin abgesagt, musst du ihn dort selbst löschen."
              confirmLabel="Trennen"
            />
          )}
        </Menu>
      </header>
      <div className="px-4 py-3">
        {account.problem && (
          <div className="mb-3 space-y-2 rounded-lg bg-warn-wash p-3 text-sm text-warn">
            <p>{problemText(account.problem, account.provider)}</p>
            {account.problem !== "calendar" && <ConnectButton provider={account.provider} email={account.email} icon="repeat">Neu verbinden</ConnectButton>}
          </div>
        )}
        {account.calendars ? children : !account.problem && <p className="text-sm text-muted">Die Liste lässt sich gerade nicht laden. Deine Auswahl gilt weiter.</p>}
      </div>
    </section>
  );
}

function CalendarList({ account, busy, target, onToggle }: { account: AccountCalendars; busy: string[]; target: Target | null; onToggle: (id: string, on: boolean) => void }) {
  const [all, setAll] = useState(false);
  const calendars = account.calendars ?? [];
  // Angehakte stehen immer da, auch wenn sie weit hinten in der Liste sind
  const [shown] = useState(() => new Set(calendars.filter((c, i) => i < SHOWN || account.busy.includes(c.id) || isSame(target, account.id, c.id)).map((c) => c.id)));
  const visible = all || calendars.length <= shown.size + 1 ? calendars : calendars.filter((c) => shown.has(c.id));
  return (
    <>
      <ul className="gap-x-6 sm:columns-2">
        {visible.map((c) => {
          const isTarget = isSame(target, account.id, c.id);
          return (
            <li key={c.id} className="break-inside-avoid">
              <label className="flex min-h-10 items-start gap-3 py-1.5 text-sm">
                <input type="checkbox" className="mt-0.5" checked={isTarget || busy.includes(c.id)} disabled={isTarget} onChange={(e) => onToggle(c.id, e.target.checked)} />
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {c.name}
                  {c.id === PRIMARY && <span className="text-muted"> (Hauptkalender)</span>}
                  {isTarget && <span className="block text-xs text-muted">Zählt immer, weil neue Termine hier landen</span>}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      {visible.length < calendars.length && (
        <button type="button" className="link mt-1 text-sm" onClick={() => setAll(true)}>Alle {calendars.length} Kalender zeigen</button>
      )}
    </>
  );
}
