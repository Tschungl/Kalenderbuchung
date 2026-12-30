"use client";

import { useState } from "react";
import { OrgMark } from "@/components/OrgMark";
import { LogoField } from "@/components/LogoField";
import { useT } from "@/components/TeamLanguage";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { SaveBar } from "@/components/ui/SaveBar";
import { durationRange } from "@/lib/bookable";
import { BUTTON_STYLES, FONT_FAMILY, FONT_STYLES, PAGE_THEMES, brandingStyle, type Branding } from "@/lib/branding";
import type { ActionState } from "@/lib/formAction";
import { pageTexts } from "@/lib/texts/page";
import { both, type Both } from "@/lib/texts/team";
import { langOf, LANGUAGES, SALUTATIONS, voiceOf, type Voice } from "@/lib/texts/voice";

type Props = {
  initial: Branding;
  orgName: string;
  sampleEvents: { title: string; durationMin: number; moreDurations: number[] }[];
  disabled: boolean;
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
};

const PRESET_COLORS = {
  "#17604b": both("Tannengrün", "Forest green"),
  "#2563eb": both("Blau", "Blue"),
  "#0f766e": both("Petrol", "Teal"),
  "#7c3aed": both("Violett", "Violet"),
  "#db2777": both("Pink", "Pink"),
  "#c2410c": both("Rostrot", "Rust red"),
  "#0f172a": both("Nachtblau", "Night blue"),
};
const RADIUS_CLASS: Record<string, string> = { rounded: "rounded-md", square: "", pill: "rounded-full" };
const THEME_CLASS: Record<string, string> = { light: "bg-white", tinted: "bg-accent-wash", dark: "bg-[#0f1614]" };
const LANGUAGE_CHOICES = { ...LANGUAGES, BROWSER: both("Nach Browser", "By browser") };
const LANGUAGE_HINTS = {
  DE: both("Gilt für alle festen Texte auf der Buchungsseite, im Chat und in E-Mails.", "Applies to all fixed texts on the booking page, in the chat and in emails."),
  EN: both("Gilt für alle festen Texte auf der Buchungsseite, im Chat und in E-Mails. Deine eigenen Texte schreibst du dann auch auf Englisch.", "Applies to all fixed texts on the booking page, in the chat and in emails. Remember to write your own texts in English too."),
  BROWSER: both("Wer einen deutschen Browser hat, sieht Deutsch, alle anderen Englisch. Deine eigenen Texte werden nicht übersetzt.", "Visitors with a German browser see German, everyone else sees English. Your own texts are not translated."),
};
/** Beispiele für die eigenen Texte */
const EXAMPLES: Record<Voice, { event: string; welcome: string; thanks: string }> = {
  SIE: { event: "Erstgespräch", welcome: "Wählen Sie ein passendes Gespräch. Wir freuen uns auf Sie!", thanks: "Vielen Dank! Bitte halten Sie Ihre Unterlagen bereit." },
  DU: { event: "Erstgespräch", welcome: "Such dir ein passendes Gespräch aus. Wir freuen uns auf dich!", thanks: "Vielen Dank! Bitte halte deine Unterlagen bereit." },
  EN: { event: "Introductory call", welcome: "Choose the meeting that suits you. We look forward to talking to you!", thanks: "Thank you! Please have your documents ready." },
};

export function BrandingEditor({ initial, orgName, sampleEvents, disabled, action }: Props) {
  const t = useT();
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
          {disabled && <p className="text-sm text-muted">{t("Nur Inhaber und Admins können das ändern.", "Only owners and admins can change this.")}</p>}
          <LogoField logo={b.logoUrl} saved={savedLogo} onChange={(logo) => set("logoUrl", logo)} />
          <div>
            <label className="label" htmlFor="brandColor">{t("Farbe", "Colour")}</label>
            <div className="flex flex-wrap items-center gap-2">
              {Object.entries(PRESET_COLORS).map(([color, name]) => (
                <button
                  key={color}
                  type="button"
                  aria-label={t(name)}
                  title={t(name)}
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
                title={t("Eigene Farbe", "Custom colour")}
                value={b.brandColor}
                onChange={(e) => set("brandColor", e.target.value)}
                className="h-9 w-14 cursor-pointer rounded-lg border border-line-strong bg-surface p-1"
              />
            </div>
          </div>
          <Choice label={t("Schrift", "Font")} name="fontStyle" options={FONT_STYLES} value={b.fontStyle} onChange={(v) => set("fontStyle", v)}>
            {(key) => <span className="text-xl font-semibold leading-none" style={{ fontFamily: FONT_FAMILY[key] }}>Aa</span>}
          </Choice>
          <Choice label={t("Knöpfe", "Buttons")} name="buttonStyle" options={BUTTON_STYLES} value={b.buttonStyle} onChange={(v) => set("buttonStyle", v)}>
            {(key) => <span className={`h-5 w-10 bg-accent ${RADIUS_CLASS[key]}`} />}
          </Choice>
          <Choice label={t("Hintergrund", "Background")} name="pageTheme" options={PAGE_THEMES} value={b.pageTheme} onChange={(v) => set("pageTheme", v)}>
            {(key) => <span className={`h-5 w-10 rounded-md border border-line-strong ${THEME_CLASS[key]}`} />}
          </Choice>
          <div>
            <Choice label={t("Sprache der Kunden", "Language for customers")} name="language" options={LANGUAGE_CHOICES} value={b.language ?? "BROWSER"} onChange={(v) => set("language", v === "BROWSER" ? null : (v as Branding["language"]))} />
            <p className="hint">{t(LANGUAGE_HINTS[b.language ?? "BROWSER"])}</p>
          </div>
          {b.language === "EN" ? (
            <input type="hidden" name="salutation" value={b.salutation} />
          ) : (
            <Choice label={t("Anrede der Kunden", "Form of address in German")} name="salutation" options={SALUTATIONS} value={b.salutation} onChange={(v) => set("salutation", v)} />
          )}
          <div>
            <label className="label" htmlFor="welcomeTitle">{t("Überschrift", "Heading")}</label>
            <input className="input" lang={langOf(voice)} id="welcomeTitle" name="welcomeTitle" maxLength={120} value={b.welcomeTitle ?? ""} placeholder={tx.bookWith(orgName)} onChange={(e) => set("welcomeTitle", e.target.value || null)} />
          </div>
          <div>
            <label className="label" htmlFor="welcomeText">{t("Begrüßung", "Welcome text")}</label>
            <textarea className="input" lang={langOf(voice)} id="welcomeText" name="welcomeText" rows={3} maxLength={2000} value={b.welcomeText ?? ""} placeholder={examples.welcome} onChange={(e) => set("welcomeText", e.target.value || null)} />
          </div>
          <div>
            <label className="label" htmlFor="confirmationText">{t("Text nach der Buchung", "Text after booking")}</label>
            <textarea className="input" lang={langOf(voice)} id="confirmationText" name="confirmationText" rows={2} maxLength={1000} value={b.confirmationText ?? ""} placeholder={examples.thanks} onChange={(e) => set("confirmationText", e.target.value || null)} />
          </div>
        </fieldset>

        <div className="lg:sticky lg:top-6">
          <p className="mb-2 text-sm font-semibold text-muted">{t("Vorschau", "Preview")}</p>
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
            <SubmitButton busy={t("Wird gespeichert…", "Saving…")}>{t("Gestaltung speichern", "Save design")}</SubmitButton>
          </SaveBar>
        </div>
      )}
    </ActionForm>
  );
}

function Choice({
  label,
  name,
  options,
  value,
  onChange,
  children,
}: {
  label: string;
  name: string;
  options: Record<string, Both>;
  value: string;
  onChange: (v: string) => void;
  /** Kleine Ansicht über dem Namen */
  children?: (key: string) => React.ReactNode;
}) {
  const t = useT();
  return (
    <fieldset>
      <legend className="label">{label}</legend>
      <div className="grid grid-flow-col gap-2 [grid-auto-columns:minmax(0,1fr)]">
        {Object.entries(options).map(([key, text]) => (
          <label key={key} className="choice flex-col items-center gap-2 px-2 text-center">
            <input type="radio" name={name} value={key} checked={value === key} onChange={() => onChange(key)} className="sr-only" />
            {children && <span className="grid h-6 place-items-center" aria-hidden="true">{children(key)}</span>}
            <span className="font-medium leading-tight">{t(text)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
