"use client";

import type { SchedulingMode } from "@prisma/client";
import { useState } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { CopyButton } from "@/components/ui/CopyButton";
import { Icon } from "@/components/ui/Icon";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";

export type Member = { id: string; name: string; calendar: boolean; timeZone: string };
export type Host = { userId: string; required: boolean; weight: number };
/** Buchungsseite, auf der diese Person schon ausgewählt ist */
export type PersonalLink = { name: string; url: string };

const MODES: { mode: SchedulingMode; label: string; text: string }[] = [
  { mode: "SINGLE", label: "Eine Person", text: "Alle Termine finden mit derselben Person statt." },
  { mode: "COLLECTIVE", label: "Alle zusammen", text: "Buchbar sind nur Zeiten, in denen alle frei sind." },
  { mode: "ROUND_ROBIN", label: "Reihum im Team", text: "Eine freie Person übernimmt, gleichmäßig verteilt." },
];
const SEARCH_FROM = 9;

/** Wer die Termine annimmt. Zusätze wie „optional“ und Anteil erscheinen nur, wo sie etwas bewirken. */
export function HostPicker({
  members,
  mode: savedMode,
  hosts: savedHosts,
  hostChoice,
  links,
  group,
}: {
  members: Member[];
  mode: SchedulingMode;
  hosts: Host[];
  /** Kunden suchen sich die Person aus */
  hostChoice: boolean;
  links: PersonalLink[];
  /** Bei Gruppenterminen steht fest, wer sie hält */
  group: boolean;
}) {
  const [mode, setMode] = useState(savedMode);
  const [choice, setChoice] = useState(hostChoice);
  const [hosts, setHosts] = useState(savedHosts);
  const [search, setSearch] = useState("");
  // Beim Öffnen stehen die Gewählten oben, danach springt beim Anklicken nichts mehr um
  const [order] = useState(() => [...members].sort((a, b) => Number(isHost(savedHosts, b.id)) - Number(isHost(savedHosts, a.id))));
  const single = mode === "SINGLE";
  const shown = single ? hosts.slice(0, 1) : hosts;
  const query = search.trim().toLowerCase();
  const change = (id: string, patch: Partial<Host>) => setHosts((all) => all.map((h) => (h.userId === id ? { ...h, ...patch } : h)));
  const toggle = (id: string, on: boolean) => {
    const added = { userId: id, required: true, weight: 1 };
    setHosts((all) => (single ? [added] : on ? [...all, added] : all.filter((h) => h.userId !== id)));
  };

  return (
    <>
      <fieldset>
        <legend className="sr-only">Wie sind die Termine verteilt?</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {MODES.map((m) => (
            <label key={m.mode} className="choice">
              <input type="radio" name="mode" value={m.mode} checked={mode === m.mode} onChange={() => setMode(m.mode)} className="mt-0.5" />
              <span>
                <span className="block font-semibold">{m.label}</span>
                <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted">{m.text}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="label">{single ? "Gastgeber" : `Gastgeber (${shown.length} ausgewählt)`}</legend>
        {members.length >= SEARCH_FROM && (
          <input type="search" className="input mb-2" placeholder="Person suchen" aria-label="Person suchen" value={search} onChange={(e) => setSearch(e.target.value)} />
        )}
        <div className="max-h-96 divide-y divide-line overflow-y-auto rounded-xl border border-line">
          {order.map((m) => {
            const host = shown.find((h) => h.userId === m.id);
            return (
              <div key={m.id} hidden={!!query && !m.name.toLowerCase().includes(query)} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2 text-sm [&[hidden]]:hidden">
                <label className="flex min-h-9 min-w-44 flex-1 cursor-pointer items-center gap-3">
                  <input type={single ? "radio" : "checkbox"} name="hostIds" value={m.id} checked={!!host} onChange={(e) => toggle(m.id, e.target.checked)} />
                  <Avatar name={m.name} className="h-7 w-7 text-[0.6875rem]" />
                  <span className="min-w-0">
                    <span className="font-medium [overflow-wrap:anywhere]">{m.name}</span>
                    {host && !m.calendar && <span className="block text-xs text-warn">Kalender nicht verbunden</span>}
                  </span>
                </label>
                {host && mode === "COLLECTIVE" && (
                  <Select className="w-44" name={`optional_${m.id}`} aria-label={`Teilnahme von ${m.name}`} value={host.required ? "" : "on"} onChange={(e) => change(m.id, { required: e.target.value !== "on" })}>
                    <option value="">Muss dabei sein</option>
                    <option value="on">Wenn frei</option>
                  </Select>
                )}
                {host && mode === "ROUND_ROBIN" && (
                  <Select className="w-44" name={`weight_${m.id}`} aria-label={`Anteil von ${m.name}`} value={host.weight} onChange={(e) => change(m.id, { weight: Number(e.target.value) })}>
                    {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>{n === 1 ? "Normaler Anteil" : `${n}-facher Anteil`}</option>
                    ))}
                  </Select>
                )}
              </div>
            );
          })}
        </div>
        {!single && !shown.length && (
          <p className="hint flex items-center gap-1.5 text-warn"><Icon name="user" className="h-4 w-4" />Wähle mindestens eine Person aus.</p>
        )}
      </fieldset>
      {mode === "ROUND_ROBIN" && !group && (
        <div className="space-y-3">
          <Switch
            name="hostChoice"
            label="Kunden können sich aussuchen, bei wem der Termin ist"
            hint="Auf der Buchungsseite stehen dann die Namen zur Wahl. Wem es egal ist, der kommt reihum zu jemandem, der Zeit hat."
            checked={choice}
            onChange={(e) => setChoice(e.target.checked)}
          />
          {choice && links.length > 0 && (
            <details className="text-sm">
              <summary className="font-medium">Persönliche Links, zum Beispiel für die eigene Signatur</summary>
              <ul className="mt-2 divide-y divide-line rounded-xl border border-line">
                {links.map(({ name, url }) => (
                  <li key={url} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span className="flex min-w-0 items-center gap-3">
                      <Avatar name={name} className="h-7 w-7 text-[0.6875rem]" />
                      <span className="truncate font-medium">{name}</span>
                    </span>
                    <CopyButton value={url} label="Kopieren" className="btn-secondary btn-sm" />
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </>
  );
}

function isHost(hosts: Host[], id: string) {
  return hosts.some((h) => h.userId === id);
}
