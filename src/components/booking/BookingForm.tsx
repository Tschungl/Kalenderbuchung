"use client";

import { useState } from "react";
import { Icon } from "@/components/ui/Icon";
import type { Booked } from "@/lib/bookedResult";
import type { IntakeQuestion } from "@/lib/intake";
import { t, type Anrede } from "@/lib/salutation";
import { BackButton } from "./BackButton";
import { PrivacyNote } from "./PrivacyNote";
import { QuestionFields, answersFrom } from "./QuestionFields";
import { fromLink, postJson } from "./request";

type Guest = { id: number; name: string; email: string };

export function BookingForm({
  org,
  event,
  start,
  timeZone,
  maxGuests,
  questions,
  privacyUrl,
  anrede,
  asRequest,
  onBack,
  onDone,
}: {
  org: string;
  event: string;
  start: number;
  timeZone: string;
  maxGuests: number;
  questions: IntakeQuestion[];
  privacyUrl?: string | null;
  anrede?: Anrede;
  asRequest?: boolean;
  /** taken = die Zeit wurde inzwischen vergeben */
  onBack: (taken: boolean) => void;
  onDone: (result: Booked) => void;
}) {
  const [guests, setGuests] = useState<Guest[]>([]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ start: number; text: string; taken: boolean } | null>(null);
  // Das Formular bleibt erhalten, wenn jemand eine andere Zeit wählt. Der Fehler gehört zur alten.
  const error = failed?.start === start ? failed : null;

  const updateGuest = (id: number, change: Partial<Guest>) => setGuests((all) => all.map((g) => (g.id === id ? { ...g, ...change } : g)));

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget);
    const invited = guests.map((g) => ({ email: g.email.trim(), name: g.name.trim() || undefined })).filter((g) => g.email);
    setBusy(true);
    setFailed(null);
    const res = await postJson<Booked>(
      "/api/bookings",
      {
        org,
        event,
        start: new Date(start).toISOString(),
        name: form.get("name"),
        email: form.get("email"),
        notes: form.get("notes") || undefined,
        guests: invited,
        answers: answersFrom(form, questions),
        timeZone,
      },
      "Die Buchung hat nicht geklappt. Bitte erneut versuchen.",
    );
    setBusy(false);
    if (res.ok) onDone(res.data);
    else setFailed({ start, text: res.error, taken: res.status === 409 });
  }

  return (
    <form className="max-w-md" onSubmit={submit}>
      <BackButton onClick={() => onBack(!!error?.taken)}>Andere Zeit wählen</BackButton>
      <h2 className="text-xl font-bold">Kontaktdaten</h2>
      <div className="mt-5 space-y-4">
        <div>
          <label className="label" htmlFor="name">Name</label>
          <input className="input" id="name" name="name" autoComplete="name" maxLength={120} required defaultValue={fromLink("name")} />
        </div>
        <div>
          <label className="label" htmlFor="email">E-Mail</label>
          <input className="input" id="email" name="email" type="email" autoComplete="email" inputMode="email" required defaultValue={fromLink("email")} />
        </div>
        <QuestionFields questions={questions} />
        <div>
          <label className="label" htmlFor="notes">
            {questions.length ? "Weitere Hinweise" : "Worum geht es?"} <span className="font-normal text-muted">(optional)</span>
          </label>
          <textarea className="input" id="notes" name="notes" rows={3} maxLength={2000} />
        </div>
        {maxGuests > 0 && (
          <fieldset className="space-y-2">
            {guests.length > 0 && <legend className="label">Kollegen einladen</legend>}
            {guests.map((g, i) => (
              <div key={g.id} className="flex gap-2">
                <input
                  className="input min-w-0 flex-1"
                  aria-label={`Name Kollege ${i + 1}`}
                  placeholder="Name (optional)"
                  value={g.name}
                  onChange={(e) => updateGuest(g.id, { name: e.target.value })}
                />
                <input
                  className="input min-w-0 flex-1"
                  type="email"
                  required
                  aria-label={`E-Mail Kollege ${i + 1}`}
                  placeholder="E-Mail"
                  value={g.email}
                  onChange={(e) => updateGuest(g.id, { email: e.target.value })}
                />
                <button type="button" className="btn-icon" aria-label={`Kollege ${i + 1} entfernen`} onClick={() => setGuests((all) => all.filter((x) => x.id !== g.id))}>
                  <Icon name="close" className="h-4 w-4" />
                </button>
              </div>
            ))}
            {guests.length < maxGuests && (
              <button type="button" className="link inline-flex items-center gap-1 text-sm" onClick={() => setGuests((all) => [...all, { id: Date.now(), name: "", email: "" }])}>
                <Icon name="plus" className="h-4 w-4" />
                {guests.length ? "Weitere Person" : "Kollegen einladen"}
              </button>
            )}
            {guests.length > 0 && (
              <p className="text-xs text-muted">Eingeladene Personen bekommen eine Kalendereinladung und eine E-Mail mit allen Infos.</p>
            )}
          </fieldset>
        )}
        {error && (
          <div className="rounded-lg bg-bad-wash p-3 text-sm text-bad" role="alert">
            <p>{error.text}</p>
            {error.taken && (
              <button type="button" className="mt-1 font-semibold underline underline-offset-4" onClick={() => onBack(true)}>
                Freie Zeiten neu laden
              </button>
            )}
          </div>
        )}
        {asRequest && <p className="text-sm text-soft">{t(anrede).waitForConfirmation}</p>}
        <button className="btn min-h-12 w-full text-base" disabled={busy || error?.taken}>
          {asRequest ? (busy ? "Wird gesendet…" : "Termin anfragen") : busy ? "Wird gebucht…" : "Termin buchen"}
        </button>
        <PrivacyNote url={privacyUrl} anrede={anrede} />
      </div>
    </form>
  );
}
