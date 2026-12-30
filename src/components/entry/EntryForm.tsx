"use client";

import type { Language } from "@prisma/client";
import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { enterBookingFromDashboard } from "@/app/dashboard/actions";
import { QuestionFields } from "@/components/booking/QuestionFields";
import { VoiceProvider } from "@/components/booking/VoiceProvider";
import { ActionForm } from "@/components/ui/ActionForm";
import { EmailSubmitButton } from "@/components/ui/EmailSubmitButton";
import { SaveBar } from "@/components/ui/SaveBar";
import { Section } from "@/components/ui/Section";
import { Select } from "@/components/ui/Select";
import { fieldName } from "@/lib/answersFrom";
import type { IntakeQuestion } from "@/lib/intake";
import { LANGUAGES } from "@/lib/texts/voice";
import { SINGLE, SeriesContext } from "./RepeatField";

/** Was in der Adresse der Seite steht: Meeting-Typ und Gastgeber */
type Choice = { typ: string; bei: string };

type Props = {
  types: { slug: string; title: string }[];
  choice: Choice;
  /** Zeit aus der Adresse. Sie bleibt, wenn sich der Meeting-Typ ändert. */
  start?: string;
  /** Zur Auswahl stehen Gastgeber nur, wenn das Team reihum drankommt */
  hosts: { id: string; name: string }[];
  /** Mit wem der Termin stattfindet, z.B. „bei dir und Ben Koch“ */
  withWhom: string;
  /** Angaben aus einem früheren Termin */
  contact?: { id: string; name: string; email: string | null; company: string | null; phone: string | null };
  questions: IntakeQuestion[];
  /** Sprache der Mails, wenn sie nicht fest eingestellt ist */
  language?: Language;
  /** Die Auswahl der Zeit */
  children: React.ReactNode;
};

/** Termin eintragen, während der Kunde am Telefon ist oder am Tresen steht */
export function EntryForm({ types, choice, start = "", hosts, withWhom, contact, questions, language, children }: Props) {
  // Fragt der Meeting-Typ nach einer Telefonnummer, gehört sie zu dieser Frage
  const phone = questions.find((q) => q.kind === "phone");
  const router = useRouter();
  const [loading, startTransition] = useTransition();
  const [shown, show] = useOptimistic(choice);
  const [series, setSeries] = useState(SINGLE);
  const several = series.count > 1;

  function choose(change: Partial<Choice>) {
    const next = { ...shown, ...change };
    startTransition(() => {
      show(next);
      const query = new URLSearchParams(Object.entries({ ...next, kunde: contact?.id ?? "", start }).filter(([, value]) => value));
      router.replace(`/dashboard/bookings/neu?${query}`, { scroll: false });
    });
  }

  return (
    <ActionForm action={enterBookingFromDashboard} hideMessage className="space-y-8">
      {contact && <input type="hidden" name="kunde" value={contact.id} />}
      <Section title="Termin" text={`Findet ${withWhom} statt.`}>
        <div className={hosts.length ? "grid gap-5 sm:grid-cols-2" : ""}>
          <div>
            <label className="label" htmlFor="typ">Meeting-Typ</label>
            <Select id="typ" name="typ" value={shown.typ} onChange={(e) => choose({ typ: e.target.value })}>
              {types.map((t) => <option key={t.slug} value={t.slug}>{t.title}</option>)}
            </Select>
          </div>
          {hosts.length > 0 && (
            <div>
              <label className="label" htmlFor="bei">Bei wem?</label>
              <Select id="bei" name="bei" value={shown.bei} onChange={(e) => choose({ bei: e.target.value })}>
                <option value="">Wer als Nächstes dran ist</option>
                {hosts.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
              </Select>
            </div>
          )}
        </div>
      </Section>
      <Section title="Zeit" text="Vorlauf, Limits und Buchungszeitraum gelten nur für Kunden. Du kannst jede Zeit nehmen, die in den Kalendern frei ist.">
        <div className={`transition-opacity ${loading ? "pointer-events-none opacity-50" : ""}`} aria-busy={loading}>
          <SeriesContext value={setSeries}>{children}</SeriesContext>
        </div>
      </Section>
      <Section title="Kunde" text="Nur der Name ist Pflicht.">
        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="name">Name</label>
            <input className="input" id="name" name="name" autoComplete="off" maxLength={120} required defaultValue={contact?.name} />
          </div>
          <div>
            <label className="label" htmlFor="company">Firma <span className="font-normal text-muted">(optional)</span></label>
            <input className="input" id="company" name="company" autoComplete="off" maxLength={120} defaultValue={contact?.company ?? ""} />
          </div>
        </div>
        {/* Eine eigene Frage nach der Nummer kann lang sein und bekommt eine eigene Zeile */}
        <div className={`grid gap-5 ${phone ? "" : "sm:grid-cols-2"}`}>
          <div>
            <label className="label" htmlFor="email">E-Mail <span className="font-normal text-muted">(optional)</span></label>
            <input className="input" id="email" name="email" type="email" autoComplete="off" inputMode="email" defaultValue={contact?.email ?? ""} aria-describedby="email-hint" />
            <p className="hint" id="email-hint">Dorthin gehen Bestätigung und Erinnerungen. Ohne Adresse bekommt der Kunde keine Nachricht.</p>
          </div>
          <div>
            <label className="label" htmlFor="phone">{phone?.text ?? "Telefon"} <span className="font-normal text-muted">(optional)</span></label>
            <input
              className="input"
              id="phone"
              name={phone ? fieldName(phone) : "phone"}
              type="tel"
              autoComplete="off"
              pattern="\+?[0-9 \(\)\/.\-]{5,30}"
              title="Zum Beispiel +49 30 123456"
              defaultValue={contact?.phone ?? ""}
            />
          </div>
        </div>
        <VoiceProvider voice="DU">
          <QuestionFields questions={questions.filter((q) => q !== phone)} />
        </VoiceProvider>
        <div>
          <label className="label" htmlFor="notes">Anliegen <span className="font-normal text-muted">(optional)</span></label>
          <textarea className="input" id="notes" name="notes" rows={3} maxLength={2000} aria-describedby="notes-hint" />
          <p className="hint" id="notes-hint">Steht auch in der Einladung, die der Kunde bekommt.</p>
        </div>
        {language && (
          <div>
            <label className="label" htmlFor="language">Sprache der E-Mails</label>
            <Select id="language" name="language" defaultValue={language} className="sm:w-56">
              {Object.entries(LANGUAGES).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
            </Select>
          </div>
        )}
      </Section>
      <SaveBar>
        <EmailSubmitButton busy={several ? "Werden eingetragen…" : "Wird eingetragen…"} disabled={loading || series.checking || !series.count}>
          {several ? `${series.count} Termine eintragen` : "Termin eintragen"}
        </EmailSubmitButton>
      </SaveBar>
    </ActionForm>
  );
}
