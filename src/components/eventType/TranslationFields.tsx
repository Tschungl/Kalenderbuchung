"use client";

import { useEffect, useRef, useState } from "react";
import { useT } from "@/components/TeamLanguage";
import { Switch } from "@/components/ui/Switch";
import type { IntakeQuestion } from "@/lib/intake";
import { both } from "@/lib/texts/team";
import { customerTexts, untranslated, type Translation } from "@/lib/translation";

const VERSION = { EN: both("Englische Fassung ansehen und ändern", "View and edit the English version"), DE: both("Deutsche Fassung ansehen und ändern", "View and edit the German version") };

/** Die Texte, wie sie gerade im Formular stehen */
function textsIn(form: HTMLFormElement) {
  const data = new FormData(form);
  const text = (name: string) => String(data.get(name) ?? "");
  const questions = JSON.parse(text("intake_questions") || "[]") as IntakeQuestion[];
  return customerTexts({
    title: text("title"),
    description: text("description"),
    customerNote: text("customerNote"),
    intake: { enabled: data.has("intake_enabled"), mode: data.get("intake_mode") === "chat" && data.get("kind") !== "group" ? "chat" : "form", intro: text("intake_intro"), questions },
    followUp: { enabled: data.has("followUp_enabled"), subject: text("followUp_subject"), text: text("followUp_text"), linkLabel: text("followUp_linkLabel"), linkUrl: "", afterMin: 0, askFirst: true },
  });
}

/** Die zweite Sprache des Meeting-Typs: von der KI übersetzt und von Hand änderbar */
export function TranslationFields({ translation, byBrowser, assistantReady }: { translation: Translation; byBrowser: boolean; assistantReady: boolean }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const [originals, setOriginals] = useState<string[]>([]);
  // Nach dem Speichern kommen neue Übersetzungen dazu. Dann gilt, was gespeichert ist.
  const saved = JSON.stringify(translation);
  const [state, setState] = useState({ saved, texts: translation.texts });
  if (state.saved !== saved) setState({ saved, texts: translation.texts });
  const { texts } = state;

  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    let timer: ReturnType<typeof setTimeout>;
    const read = () => {
      const now = textsIn(form);
      setOriginals((before) => (JSON.stringify(before) === JSON.stringify(now) ? before : now));
    };
    // Erst wenn React die Eingabe übernommen hat
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(read, 50);
    };
    later();
    const events = ["input", "change", "click"];
    for (const event of events) form.addEventListener(event, later);
    return () => {
      clearTimeout(timer);
      for (const event of events) form.removeEventListener(event, later);
    };
  }, []);

  const missing = untranslated(originals, { ...translation, texts }).length;
  return (
    <div ref={ref} className="space-y-5">
      <input type="hidden" name="translation" value={JSON.stringify({ language: translation.language, texts })} />
      <Switch
        name="translation_auto"
        label={t("Automatisch mit KI übersetzen", "Translate automatically with AI")}
        hint={t("Beim Speichern übersetzt die KI, was noch fehlt oder sich geändert hat. Was du selbst änderst, bleibt stehen, bis du den ursprünglichen Text änderst.", "When you save, the AI translates whatever is missing or has changed. Your own edits are kept until you change the original text.")}
        defaultChecked={translation.auto ?? byBrowser}
      />
      {!assistantReady && <p className="hint">{t("Die KI ist auf diesem Server noch nicht eingerichtet. Bis dahin kannst du die Übersetzung selbst eintragen.", "The AI has not been set up on this server yet. Until then, you can enter the translation yourself.")}</p>}
      {!byBrowser && <p className="hint">{t("Die Sprache für Kunden ist fest eingestellt. Umschalten können Kunden nur, wenn sie sich nach dem Browser richtet.", "The language for customers is fixed. Customers can only switch if it follows their browser.")}</p>}
      {originals.length > 0 && (
        <details className="border-t border-line pt-5">
          <summary className="cursor-pointer text-sm font-semibold">
            {t(VERSION[translation.language])}
            <span className="font-normal text-muted"> ({missing ? t(`${missing} von ${originals.length} fehlen noch`, `${missing} of ${originals.length} still missing`) : t("vollständig", "complete")})</span>
          </summary>
          <div className="mt-4 space-y-4">
            {originals.map((original, i) => {
              const long = original.length > 80 || original.includes("\n") || (texts[original]?.length ?? 0) > 100;
              const field = {
                id: `uebersetzung-${i}`,
                className: "input",
                lang: translation.language.toLowerCase(),
                maxLength: 6000,
                value: Object.hasOwn(texts, original) ? texts[original] : "",
                onChange: (e: { target: { value: string } }) => setState({ saved, texts: { ...texts, [original]: e.target.value } }),
              };
              return (
                <div key={original}>
                  <label className="label whitespace-pre-line [overflow-wrap:anywhere]" htmlFor={field.id}>{original}</label>
                  {long ? <textarea {...field} rows={Math.min(8, Math.max(3, original.split("\n").length + 1))} /> : <input {...field} />}
                </div>
              );
            })}
          </div>
        </details>
      )}
    </div>
  );
}
