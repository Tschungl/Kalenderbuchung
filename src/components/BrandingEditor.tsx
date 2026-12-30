"use client";

import { useState } from "react";
import { OrgMark } from "@/components/BrandedPage";
import { LogoField } from "@/components/LogoField";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { SaveBar } from "@/components/ui/SaveBar";
import { durationRange } from "@/lib/bookable";
import { BUTTON_STYLES, FONT_FAMILY, FONT_STYLES, PAGE_THEMES, brandingStyle, type Branding } from "@/lib/branding";
import type { ActionState } from "@/lib/formAction";
import { pageTexts } from "@/lib/texts/page";
import { LANGUAGES, SALUTATIONS, voiceOf, type Voice } from "@/lib/texts/voice";

type Props = {
  initial: Branding;
  orgName: string;
  sampleEvents: { title: string; durationMin: number; moreDurations: number[] }[];
  disabled: boolean;
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
};

const PRESET_COLORS = {
  "#17604b": "Tannengrün",
  "#2563eb": "Blau",
  "#0f766e": "Petrol",
  "#7c3aed": "Violett",
  "#db2777": "Pink",
  "#c2410c": "Rostrot",
  "#0f172a": "Nachtblau",
};
const RADIUS_CLASS: Record<string, string> = { rounded: "rounded-md", square: "", pill: "rounded-full" };
const THEME_CLASS: Record<string, string> = { light: "bg-white", tinted: "bg-accent-wash", dark: "bg-[#0f1614]" };
const LANGUAGE_CHOICES = { ...LANGUAGES, BROWSER: "Nach Browser" };
const LANGUAGE_HINTS = {
  DE: "Gilt für alle festen Texte auf der Buchungsseite, im Chat und in E-Mails.",
  EN: "Gilt für alle festen Texte auf der Buchungsseite, im Chat und in E-Mails. Deine eigenen Texte schreibst du dann auch auf Englisch.",
  BROWSER: "Wer einen deutschen Browser hat, sieht Deutsch, alle anderen Englisch. Deine eigenen Texte werden nicht übersetzt.",
};
/** Beispiele für die eigenen Texte */
const EXAMPLES: Record<Voice, { event: string; welcome: string; thanks: string }> = {
  SIE: { event: "Erstgespräch", welcome: "Wählen Sie ein passendes Gespräch. Wir freuen uns auf Sie!", thanks: "Vielen Dank! Bitte halten Sie Ihre Unterlagen bereit." },
  DU: { event: "Erstgespräch", welcome: "Such dir ein passendes Gespräch aus. Wir freuen uns auf dich!", thanks: "Vielen Dank! Bitte halte deine Unterlagen bereit." },
  EN: { event: "Introductory call", welcome: "Choose the meeting that suits you. We look forward to talking to you!", thanks: "Thank you! Please have your documents ready." },
};

export function BrandingEditor({ initial, orgName, sampleEvents, disabled, action }: Props) {
  const [b, setB] = useState<Branding>(initial);
  const [savedLogo, setSavedLogo] = useState(initial.logoUrl);
  const set = <K extends keyof Branding>(k: K, v: Branding[K]) => setB((x) => ({ ...x, [k]: v }));
  const { className, style } = brandingStyle(b);
  const voice = voiceOf(b.language ?? "DE", b.salutation);
  const tx = pageTexts(voice);
  const examples = EXAMPLES[voice];
  const events = sampleEvents.length ? sampleEvents.slice(0, 3) : [{ title: examples.event, durationMin: 30, moreDurations: [] }];

  return (
    <ActionForm action={action} hideMessage onSuccess={() => setSavedLogo(b.logoUrl)}>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <fieldset disabled={disabled} className="card space-y-6">
          {disabled && <p className="text-sm text-muted">Nur Inhaber und Admins können das ändern.</p>}
          <LogoField logo={b.logoUrl} saved={savedLogo} onChange={(logo) => set("logoUrl", logo)} />
          <div>
            <label className="label" htmlFor="brandColor">Farbe</label>
            <div className="flex flex-wrap items-center gap-2">
              {Object.entries(PRESET_COLORS).map(([color, name]) => (
                <button
                  key={color}
                  type="button"
                  aria-label={name}
                  title={name}
                  aria-pressed={b.brandColor === color}
                  onClick={() => set("brandColor", color)}
                  className="h-9 w-9 rounded-full border-3 border-surface aria-pressed:outline-2 aria-pressed:outline-ink"
                  style={{ backgroundColor: color }}
                />
              ))}
              <input
                type="color"
                id="brandColor"
                name="brandColor"
                title="Eigene Farbe"
                value={b.brandColor}
                onChange={(e) => set("brandColor", e.target.value)}
                className="h-9 w-14 cursor-pointer rounded-lg border border-line-strong bg-surface p-1"
              />
            </div>
          </div>
          <Choice label="Schrift" name="fontStyle" options={FONT_STYLES} value={b.fontStyle} onChange={(v) => set("fontStyle", v)}>
            {(key) => <span className="text-xl font-semibold leading-none" style={{ fontFamily: FONT_FAMILY[key] }}>Aa</span>}
          </Choice>
          <Choice label="Knöpfe" name="buttonStyle" options={BUTTON_STYLES} value={b.buttonStyle} onChange={(v) => set("buttonStyle", v)}>
            {(key) => <span className={`h-5 w-10 bg-accent ${RADIUS_CLASS[key]}`} />}
          </Choice>
          <Choice label="Hintergrund" name="pageTheme" options={PAGE_THEMES} value={b.pageTheme} onChange={(v) => set("pageTheme", v)}>
            {(key) => <span className={`h-5 w-10 rounded-md border border-line-strong ${THEME_CLASS[key]}`} />}
          </Choice>
          <div>
            <Choice label="Sprache der Kunden" name="language" options={LANGUAGE_CHOICES} value={b.language ?? "BROWSER"} onChange={(v) => set("language", v === "BROWSER" ? null : (v as Branding["language"]))} />
            <p className="hint">{LANGUAGE_HINTS[b.language ?? "BROWSER"]}</p>
          </div>
          {b.language === "EN" ? (
            <input type="hidden" name="salutation" value={b.salutation} />
          ) : (
            <Choice label="Anrede der Kunden" name="salutation" options={SALUTATIONS} value={b.salutation} onChange={(v) => set("salutation", v)} />
          )}
          <div>
            <label className="label" htmlFor="welcomeTitle">Überschrift</label>
            <input className="input" id="welcomeTitle" name="welcomeTitle" maxLength={120} value={b.welcomeTitle ?? ""} placeholder={tx.bookWith(orgName)} onChange={(e) => set("welcomeTitle", e.target.value || null)} />
          </div>
          <div>
            <label className="label" htmlFor="welcomeText">Begrüßung</label>
            <textarea className="input" id="welcomeText" name="welcomeText" rows={3} maxLength={2000} value={b.welcomeText ?? ""} placeholder={examples.welcome} onChange={(e) => set("welcomeText", e.target.value || null)} />
          </div>
          <div>
            <label className="label" htmlFor="confirmationText">Text nach der Buchung</label>
            <textarea className="input" id="confirmationText" name="confirmationText" rows={2} maxLength={1000} value={b.confirmationText ?? ""} placeholder={examples.thanks} onChange={(e) => set("confirmationText", e.target.value || null)} />
          </div>
        </fieldset>

        <div className="lg:sticky lg:top-6">
          <p className="mb-2 text-sm font-semibold text-muted">Vorschau</p>
          <div className="overflow-hidden rounded-2xl border border-line shadow-sm">
            <div className={`branded ${className}`} style={{ ...style, minHeight: 0 }}>
              <div className="space-y-5 p-6">
                <OrgMark name={orgName} logoUrl={b.logoUrl} />
                <div>
                  <p className="text-2xl font-bold tracking-tight">{b.welcomeTitle || tx.bookWith(orgName)}</p>
                  {b.welcomeText && <p className="mt-2 line-clamp-4 whitespace-pre-line text-sm text-soft">{b.welcomeText}</p>}
                </div>
                <div className="space-y-2">
                  {events.map((e) => (
                    <div key={e.title} className="flex items-stretch overflow-hidden rounded-xl bg-surface text-ink shadow-sm">
                      <p className="grid w-16 shrink-0 place-content-center bg-accent py-3 text-center text-on-accent">
                        <span className={`font-bold leading-none ${e.moreDurations.length ? "text-sm" : ""}`}>{durationRange(e)}</span>
                        <span className="text-xs">{tx.min}</span>
                      </p>
                      <p className="self-center px-4 font-semibold">{e.title}</p>
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {["09:00", "09:30", "10:00"].map((t) => (
                    <span key={t} className="slot-btn grid place-content-center bg-surface text-sm">{t}</span>
                  ))}
                </div>
                <span className="btn w-full">{tx.book}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
      {!disabled && (
        <div className="mt-6">
          <SaveBar>
            <SubmitButton busy="Wird gespeichert…">Gestaltung speichern</SubmitButton>
          </SaveBar>
        </div>
      )}
    </ActionForm>
  );
}

function Choice<T extends Record<string, string>>({
  label,
  name,
  options,
  value,
  onChange,
  children,
}: {
  label: string;
  name: string;
  options: T;
  value: string;
  onChange: (v: string) => void;
  /** Kleine Ansicht über dem Namen */
  children?: (key: string) => React.ReactNode;
}) {
  return (
    <fieldset>
      <legend className="label">{label}</legend>
      <div className="grid grid-flow-col gap-2 [grid-auto-columns:minmax(0,1fr)]">
        {Object.entries(options).map(([key, text]) => (
          <label key={key} className="choice flex-col items-center gap-2 px-2 text-center">
            <input type="radio" name={name} value={key} checked={value === key} onChange={() => onChange(key)} className="sr-only" />
            {children && <span className="grid h-6 place-items-center" aria-hidden="true">{children(key)}</span>}
            <span className="font-medium leading-tight">{text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
