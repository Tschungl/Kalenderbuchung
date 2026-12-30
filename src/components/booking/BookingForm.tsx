"use client";

import { useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { answersFrom } from "@/lib/answersFrom";
import type { Booked } from "@/lib/bookedResult";
import type { ShownQuestion } from "@/lib/intake";
import { BackButton } from "./BackButton";
import { FollowUpConsent } from "./FollowUpConsent";
import { PrivacyNote } from "./PrivacyNote";
import { QuestionFields } from "./QuestionFields";
import { fromLink, newRequestKey, usePostJson } from "./request";
import { useBotCheck } from "./useBotCheck";
import { useEmailQuestion } from "./useEmailQuestion";
import { useTexts } from "./VoiceProvider";

type Guest = { id: number; name: string; email: string };

export function BookingForm({
  org,
  event,
  start,
  duration,
  host,
  timeZone,
  maxGuests,
  group,
  questions,
  followUpFrom,
  privacyUrl,
  asRequest,
  onBack,
  onDone,
}: {
  org: string;
  event: string;
  start: number;
  duration: number;
  /** Ausgesuchte Person, leer = egal */
  host?: string;
  timeZone: string;
  maxGuests: number;
  /** Zum selben Termin kommen auch andere Kunden */
  group?: boolean;
  questions: ShownQuestion[];
  /** Name der Firma, die nach dem Termin schreiben möchte. Fehlt, wenn sie nicht danach fragt. */
  followUpFrom?: string;
  privacyUrl?: string | null;
  asRequest?: boolean;
  /** taken = die Zeit wurde inzwischen vergeben */
  onBack: (taken: boolean) => void;
  onDone: (result: Booked) => void;
}) {
  const tx = useTexts();
  const postJson = usePostJson();
  const botCheck = useBotCheck();
  const [key] = useState(newRequestKey);
  const [guests, setGuests] = useState<Guest[]>([]);
  const [busy, setBusy] = useState(false);
  const email = useRef<HTMLInputElement>(null);
  const emailQuestion = useEmailQuestion((value) => void (email.current!.value = value));
  const [failed, setFailed] = useState<{ start: number; duration: number; host?: string; text: string; taken: boolean } | null>(null);
  // Das Formular bleibt erhalten, wenn jemand eine andere Zeit wählt. Der Fehler gehört zur alten.
  const error = failed?.start === start && failed.duration === duration && failed.host === host ? failed : null;

  const updateGuest = (id: number, change: Partial<Guest>) => setGuests((all) => all.map((g) => (g.id === id ? { ...g, ...change } : g)));
  function removeGuest(id: number) {
    setGuests((all) => all.filter((g) => g.id !== id));
    // Reichten die Plätze einer Gruppe nicht, klappt es zu weniger vielleicht doch
    setFailed(null);
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    if (emailQuestion.asks(email.current!.value)) return;
    const form = new FormData(e.currentTarget);
    const invited = guests.map((g) => ({ email: g.email.trim(), name: g.name.trim() || undefined })).filter((g) => g.email);
    setBusy(true);
    setFailed(null);
    const proof = await botCheck.take();
    const res = await postJson<Booked>(
      "/api/bookings",
      {
        org,
        event,
        start: new Date(start).toISOString(),
        duration,
        host,
        name: form.get("name"),
        email: form.get("email"),
        company: form.get("company") || undefined,
        notes: form.get("notes") || undefined,
        guests: invited,
        answers: answersFrom(form, questions),
        followUpAllowed: form.has("followUpAllowed"),
        timeZone,
        key,
        proof,
      },
      tx.bookingFailed,
      true,
    );
    setBusy(false);
    if (res.ok) return onDone(res.data);
    botCheck.prepare();
    // Ob die Buchung noch ankam, weiß ohne Antwort niemand
    setFailed({ start, duration, host, text: res.status === 0 ? `${res.error} ${tx.nothingTwice}` : res.error, taken: res.status === 409 });
  }

  return (
    <form className="max-w-md" onSubmit={submit}>
      <BackButton onClick={() => onBack(!!error?.taken)}>{tx.otherTime}</BackButton>
      <h2 className="text-xl font-bold">{tx.contact}</h2>
      <div className="mt-5 space-y-4">
        <div>
          <label className="label" htmlFor="name">{tx.name}</label>
          <input className="input" id="name" name="name" autoComplete="name" maxLength={120} required defaultValue={fromLink("name")} />
        </div>
        <div>
          <label className="label" htmlFor="email">{tx.email}</label>
          <input className="input" id="email" name="email" type="email" autoComplete="email" inputMode="email" required defaultValue={fromLink("email")} ref={email} onChange={emailQuestion.drop} />
        </div>
        <div>
          <label className="label" htmlFor="company">{tx.company} <span className="font-normal text-muted">{tx.optional}</span></label>
          <input className="input" id="company" name="company" autoComplete="organization" maxLength={120} />
        </div>
        <QuestionFields questions={questions} />
        <div>
          <label className="label" htmlFor="notes">
            {questions.length ? tx.furtherNotes : tx.whatAbout} <span className="font-normal text-muted">{tx.optional}</span>
          </label>
          <textarea className="input" id="notes" name="notes" rows={3} maxLength={2000} />
        </div>
        {/* Wer Personen einträgt und dann eine vollere Zeit wählt, muss sie weiter sehen */}
        {(maxGuests > 0 || guests.length > 0) && (
          <fieldset className="space-y-2">
            {guests.length > 0 && <legend className="label">{tx.inviteColleagues}</legend>}
            {guests.map((g, i) => (
              <div key={g.id} className="flex gap-2">
                <input
                  className="input min-w-0 flex-1"
                  aria-label={tx.colleagueName(i + 1)}
                  placeholder={`${tx.name} ${tx.optional}`}
                  value={g.name}
                  onChange={(e) => updateGuest(g.id, { name: e.target.value })}
                />
                <input
                  className="input min-w-0 flex-1"
                  type="email"
                  required
                  aria-label={tx.colleagueEmail(i + 1)}
                  placeholder={tx.email}
                  value={g.email}
                  onChange={(e) => updateGuest(g.id, { email: e.target.value })}
                />
                <button type="button" className="btn-icon" aria-label={tx.removeColleague(i + 1)} onClick={() => removeGuest(g.id)}>
                  <Icon name="close" className="h-4 w-4" />
                </button>
              </div>
            ))}
            {guests.length < maxGuests && (
              <button type="button" className="link inline-flex items-center gap-1 text-sm" onClick={() => setGuests((all) => [...all, { id: Date.now(), name: "", email: "" }])}>
                <Icon name="plus" className="h-4 w-4" />
                {guests.length ? tx.anotherPerson : tx.inviteColleagues}
              </button>
            )}
            {guests.length > 0 && <p className="text-xs text-muted">{group ? tx.placeForEach : tx.colleaguesNote}</p>}
          </fieldset>
        )}
        {followUpFrom && <FollowUpConsent org={followUpFrom} />}
        {error && (
          <div className="rounded-lg bg-bad-wash p-3 text-sm text-bad" role="alert">
            <p>{error.text}</p>
            {error.taken && (
              <button type="button" className="mt-1 font-semibold underline underline-offset-4" onClick={() => onBack(true)}>
                {tx.reloadTimes}
              </button>
            )}
          </div>
        )}
        {asRequest && <p className="text-sm text-soft">{tx.waitForConfirmation}</p>}
        {emailQuestion.question || (
          <button className="btn min-h-12 w-full text-base" disabled={busy || error?.taken}>
            {asRequest ? (busy ? tx.sending : tx.request) : busy ? tx.booking : tx.book}
          </button>
        )}
        <PrivacyNote url={privacyUrl} />
      </div>
    </form>
  );
}
