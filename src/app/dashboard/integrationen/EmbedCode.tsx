"use client";

import { useState } from "react";
import { useT } from "@/components/TeamLanguage";
import { CopyButton } from "@/components/ui/CopyButton";
import { Select } from "@/components/ui/Select";
import { useEarlyInput } from "@/components/ui/useEarlyInput";
import { both } from "@/lib/texts/team";
import type { Lang } from "@/lib/texts/voice";

const KINDS = {
  seite: [both("In der Seite", "In the page"), both("Der Kalender steht direkt auf deiner Webseite.", "The calendar appears directly on your website.")],
  popup: [both("Als Knopf", "As a button"), both("Ein Klick öffnet den Kalender in einem Fenster über der Seite.", "A click opens the calendar in a window on top of the page.")],
  iframe: [both("Als iframe", "As an iframe"), both("Für Baukästen, die keine Skripte erlauben.", "For website builders that don’t allow scripts.")],
} as const;
type Kind = keyof typeof KINDS;

/** `lang` ist leer, wenn die Einstellung aus der Gestaltung gilt */
function code(kind: Kind, base: string, path: string, lang: Lang | "") {
  const script = `<script src="${base}/embed.js" async></script>`;
  const attribute = lang && ` data-kalender-lang="${lang}"`;
  const query = lang && `?lang=${lang}`;
  if (kind === "seite") return `<div data-kalender="${path}"${attribute}></div>\n${script}`;
  if (kind === "popup") return `<a href="${base}/${path}${query}" data-kalender-popup${attribute}>${lang === "en" ? "Book an appointment" : "Termin buchen"}</a>\n${script}`;
  return `<iframe src="${base}/embed/${path}${query}" style="width:100%;min-height:700px;border:0" loading="lazy"></iframe>`;
}

/** Fertiger Code zum Einbetten, passend zu Meeting-Typ und Art */
export function EmbedCode({ base, orgSlug, events }: { base: string; orgSlug: string; events: { slug: string; title: string }[] }) {
  const t = useT();
  const [slug, setSlug] = useState(events[0]?.slug);
  const [kind, setKind] = useState<Kind>("seite");
  const [lang, setLang] = useState<Lang | "">("");
  const fields = useEarlyInput<HTMLDivElement>();
  if (!slug) return <p className="text-sm text-muted">{t("Lege zuerst einen Meeting-Typ an, der auf der Buchungsseite sichtbar ist.", "First create a meeting type that is visible on the booking page.")}</p>;
  const value = code(kind, base, `${orgSlug}/${slug}`, lang);
  return (
    <div ref={fields} className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="embedEvent">{t("Meeting-Typ", "Meeting type")}</label>
          <Select id="embedEvent" value={slug} onChange={(e) => setSlug(e.target.value)}>
            {events.map((e) => <option key={e.slug} value={e.slug}>{e.title}</option>)}
          </Select>
        </div>
        <div>
          <label className="label" htmlFor="embedLang">{t("Sprache", "Language")}</label>
          <Select id="embedLang" value={lang} onChange={(e) => setLang(e.target.value as Lang | "")}>
            <option value="">{t("Wie eingestellt", "As configured")}</option>
            <option value="de">{t("Deutsch", "German")}</option>
            <option value="en">{t("Englisch", "English")}</option>
          </Select>
        </div>
      </div>
      <fieldset>
        <legend className="label">{t("Darstellung", "Display")}</legend>
        <div className="grid grid-cols-3 gap-2">
          {(Object.keys(KINDS) as Kind[]).map((k) => (
            <label key={k} className="choice items-center justify-center px-2 py-2 text-center">
              <input type="radio" name="embedKind" value={k} checked={kind === k} onChange={() => setKind(k)} className="sr-only" />
              <span className="font-medium">{t(KINDS[k][0])}</span>
            </label>
          ))}
        </div>
        <p className="hint">{t(KINDS[kind][1])}</p>
      </fieldset>
      <div>
        <pre className="mb-2 whitespace-pre-wrap rounded-lg bg-raised p-3 text-xs leading-relaxed [overflow-wrap:anywhere]"><code>{value}</code></pre>
        <CopyButton value={value} label={t("Code kopieren", "Copy code")} className="btn-secondary" />
      </div>
    </div>
  );
}
