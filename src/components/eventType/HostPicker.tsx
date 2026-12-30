"use client";

import type { SchedulingMode } from "@prisma/client";
import { useState } from "react";
import { useT } from "@/components/TeamLanguage";
import { Avatar } from "@/components/ui/Avatar";
import { CopyButton } from "@/components/ui/CopyButton";
import { Icon } from "@/components/ui/Icon";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import { both, type Both } from "@/lib/texts/team";

export type Member = { id: string; name: string; calendar: boolean; timeZone: string };
export type Host = { userId: string; required: boolean; weight: number };
/** Buchungsseite, auf der diese Person schon ausgewählt ist */
export type PersonalLink = { name: string; url: string };

const MODES: { mode: SchedulingMode; label: Both; text: Both }[] = [
  { mode: "SINGLE", label: both("Eine Person", "One person"), text: both("Alle Termine finden mit derselben Person statt.", "All appointments take place with the same person.") },
  { mode: "COLLECTIVE", label: both("Alle zusammen", "Everyone together"), text: both("Buchbar sind nur Zeiten, in denen alle frei sind.", "Only times when everyone is free can be booked.") },
  { mode: "ROUND_ROBIN", label: both("Reihum im Team", "Taking turns in the team"), text: both("Eine freie Person übernimmt, gleichmäßig verteilt.", "One free person takes the appointment, shared out evenly.") },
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
  const t = useT();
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
        <legend className="sr-only">{t("Wie sind die Termine verteilt?", "How are appointments shared out?")}</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {MODES.map((m) => (
            <label key={m.mode} className="choice">
              <input type="radio" name="mode" value={m.mode} checked={mode === m.mode} onChange={() => setMode(m.mode)} className="mt-0.5" />
              <span>
                <span className="block font-semibold">{t(m.label)}</span>
                <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted">{t(m.text)}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="label">{single ? t("Gastgeber", "Hosts") : t(`Gastgeber (${shown.length} ausgewählt)`, `Hosts (${shown.length} selected)`)}</legend>
        {members.length >= SEARCH_FROM && (
          <input type="search" className="input mb-2" placeholder={t("Person suchen", "Search for a person")} aria-label={t("Person suchen", "Search for a person")} value={search} onChange={(e) => setSearch(e.target.value)} />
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
                    {host && !m.calendar && <span className="block text-xs text-warn">{t("Kalender nicht verbunden", "Calendar not connected")}</span>}
                  </span>
                </label>
                {host && mode === "COLLECTIVE" && (
                  <Select className="w-44" name={`optional_${m.id}`} aria-label={t(`Teilnahme von ${m.name}`, `Attendance of ${m.name}`)} value={host.required ? "" : "on"} onChange={(e) => change(m.id, { required: e.target.value !== "on" })}>
                    <option value="">{t("Muss dabei sein", "Must be there")}</option>
                    <option value="on">{t("Wenn frei", "If free")}</option>
                  </Select>
                )}
                {host && mode === "ROUND_ROBIN" && (
                  <Select className="w-44" name={`weight_${m.id}`} aria-label={t(`Anteil von ${m.name}`, `Share of ${m.name}`)} value={host.weight} onChange={(e) => change(m.id, { weight: Number(e.target.value) })}>
                    {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>{n === 1 ? t("Normaler Anteil", "Normal share") : t(`${n}-facher Anteil`, `${n}× share`)}</option>
                    ))}
                  </Select>
                )}
              </div>
            );
          })}
        </div>
        {!single && !shown.length && (
          <p className="hint flex items-center gap-1.5 text-warn"><Icon name="user" className="h-4 w-4" />{t("Wähle mindestens eine Person aus.", "Choose at least one person.")}</p>
        )}
      </fieldset>
      {mode === "ROUND_ROBIN" && !group && (
        <div className="space-y-3">
          <Switch
            name="hostChoice"
            label={t("Kunden können sich aussuchen, bei wem der Termin ist", "Customers can choose who the appointment is with")}
            hint={t("Auf der Buchungsseite stehen dann die Namen zur Wahl. Wem es egal ist, der kommt reihum zu jemandem, der Zeit hat.", "The names then appear on the booking page. Customers who don’t mind are assigned in turn to someone who is free.")}
            checked={choice}
            onChange={(e) => setChoice(e.target.checked)}
          />
          {choice && links.length > 0 && (
            <details className="text-sm">
              <summary className="font-medium">{t("Persönliche Links, zum Beispiel für die eigene Signatur", "Personal links, for example for your own signature")}</summary>
              <ul className="mt-2 divide-y divide-line rounded-xl border border-line">
                {links.map(({ name, url }) => (
                  <li key={url} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span className="flex min-w-0 items-center gap-3">
                      <Avatar name={name} className="h-7 w-7 text-[0.6875rem]" />
                      <span className="truncate font-medium">{name}</span>
                    </span>
                    <CopyButton value={url} label={t("Kopieren", "Copy")} className="btn-secondary btn-sm" />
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
