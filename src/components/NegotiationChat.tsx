"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { BackButton } from "@/components/booking/BackButton";
import { FollowUpConsent } from "@/components/booking/FollowUpConsent";
import { PrivacyNote } from "@/components/booking/PrivacyNote";
import { fromLink, usePostJson } from "@/components/booking/request";
import { useBotCheck } from "@/components/booking/useBotCheck";
import { useEmailQuestion } from "@/components/booking/useEmailQuestion";
import { useTexts } from "@/components/booking/VoiceProvider";
import { useEarlyInput } from "@/components/ui/useEarlyInput";
import type { Booked } from "@/lib/bookedResult";
import { MAX_SUGGESTIONS } from "@/lib/negotiation/rules";

type Entry = {
  role: "customer" | "assistant" | "system";
  text: string;
  at: string;
  proposals?: { start: string; label: string }[];
};
type Status = "OPEN" | "AWAITING_APPROVAL" | "BOOKED" | "DECLINED" | "CLOSED";
type Turn = { token?: string; transcript: Entry[]; status: Status; booked?: Booked };

type Start = { org: string; event: string; duration: number; /** Ausgesuchte Person, leer = egal */ host?: string; followUpFrom?: string; onBack: () => void; onBooked: (result: Booked) => void };
type Props = { privacyUrl?: string | null; /** Der Gastgeber muss jeden Termin aus dem Chat noch bestätigen */ asRequest?: boolean } & (
  /** Keine freie Zeit passt */
  | ({ mode: "new" } & Start)
  /** Fragen vor der Buchung; start ist die vorab gewählte Zeit */
  | ({ mode: "intake"; start: string; startLabel: string; intro?: string } & Start)
  /** Link aus der Mail: dort weitermachen, wo das Gespräch stand */
  | { mode: "resume"; token: string; initialTranscript: Entry[]; initialStatus: Status; booking?: Pick<Booked, "manageToken" | "pending"> }
);

export function NegotiationChat(props: Props) {
  const { mode, privacyUrl, asRequest } = props;
  const tx = useTexts();
  const postJson = usePostJson();
  const timeZone = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, []);
  const botCheck = useBotCheck(mode !== "resume");
  const [token, setToken] = useState(mode === "resume" ? props.token : null);
  const [transcript, setTranscript] = useState<Entry[]>(mode === "resume" ? props.initialTranscript : []);
  const [status, setStatus] = useState<Status>(mode === "resume" ? props.initialStatus : "OPEN");
  const [booking, setBooking] = useState(mode === "resume" ? props.booking : undefined);
  const [contact, setContact] = useState(() => ({ ...(mode === "resume" ? { name: "", email: "" } : { name: fromLink("name"), email: fromLink("email") }), company: "", followUpAllowed: false }));
  const emailQuestion = useEmailQuestion((email) => setContact({ ...contact, email }));
  const [input, setInput] = useState("");
  /** Der Kunde wählt gerade mehrere Zeiten aus, unter denen sich der Gastgeber eine aussucht. null = Ein Klick nimmt die Zeit. */
  const [picked, setPicked] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const fields = useEarlyInput<HTMLDivElement>();
  const id = useId();

  // Nur das Gespräch bewegen, nicht die Seite
  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: "smooth" });
  }, [transcript, busy]);

  async function send(text: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setInput("");
    setPicked(null);
    const before = transcript;
    if (text) setTranscript([...before, { role: "customer", text, at: new Date().toISOString() }]);
    const res =
      token || mode === "resume"
        ? await postJson<Turn>(`/api/negotiations/${token}/messages`, { message: text })
        : await postJson<Turn>("/api/negotiations", {
            org: props.org,
            event: props.event,
            duration: props.duration,
            host: props.host,
            ...contact,
            timeZone,
            message: text || undefined,
            start: mode === "intake" ? props.start : undefined,
            proof: await botCheck.take(),
          });
    setBusy(false);
    if (!res.ok) {
      if (!token && mode !== "resume") botCheck.prepare();
      // Die Nachricht steht wieder im Eingabefeld und lässt sich noch einmal senden
      setTranscript(before);
      setInput(text);
      setError(res.error);
      return;
    }
    const { data } = res;
    if (data.token) setToken(data.token);
    setTranscript(data.transcript);
    setStatus(data.status);
    if (!data.booked) return;
    if (mode === "resume") setBooking(data.booked);
    else props.onBooked(data.booked);
  }

  function choose(time: string) {
    if (!picked) void send(tx.iTake(time));
    else setPicked(picked.includes(time) ? picked.filter((p) => p !== time) : [...picked, time]);
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode !== "resume" && !token && emailQuestion.asks(contact.email)) return;
    if (input.trim() || (mode === "intake" && !token)) void send(input.trim());
  };
  const problem = error && <p role="alert" className="rounded-lg bg-bad-wash p-3 text-sm text-bad">{error}</p>;
  const mustWait = asRequest && <p className="rounded-lg bg-warn-wash p-3 text-sm text-warn">{tx.confirmedByHost}. {tx.waitForConfirmation} {tx.upToThreeTimes}</p>;
  // Wer mit einer KI schreibt, muss das von Anfang an wissen (Art. 50 KI-Verordnung)
  const notes = (
    <div className="space-y-1 text-xs text-muted">
      <p>{tx.aiNotice}</p>
      <PrivacyNote url={privacyUrl} />
    </div>
  );

  if (mode !== "resume" && !token && !busy) {
    const asking = mode === "new";
    return (
      <form className="max-w-md" onSubmit={submit}>
        <BackButton onClick={props.onBack}>{asking ? tx.backToTimes : tx.otherTime}</BackButton>
        <h2 className="text-xl font-bold">{asking ? tx.nothingSuits : tx.chatIntakeIntro}</h2>
        <p className="mt-1 text-soft">
          {!asking && <>{tx.chosen} <span className="font-medium text-ink">{props.startLabel}</span>. </>}
          {asking ? tx.negotiationIntro : props.intro || tx.intakeIntroDefault}
        </p>
        <div className="mt-5 space-y-4">
          <div>
            <label className="label" htmlFor={`${id}name`}>{tx.name}</label>
            <input className="input" id={`${id}name`} autoComplete="name" maxLength={120} required value={contact.name} onChange={(e) => setContact({ ...contact, name: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor={`${id}email`}>{tx.email}</label>
            <input className="input" id={`${id}email`} type="email" autoComplete="email" inputMode="email" required value={contact.email}
              onChange={(e) => {
                setContact({ ...contact, email: e.target.value });
                emailQuestion.drop();
              }}
            />
          </div>
          <div>
            <label className="label" htmlFor={`${id}company`}>{tx.company} <span className="font-normal text-muted">{tx.optional}</span></label>
            <input className="input" id={`${id}company`} autoComplete="organization" maxLength={120} value={contact.company} onChange={(e) => setContact({ ...contact, company: e.target.value })} />
          </div>
          {asking && (
            <div>
              <label className="label" htmlFor={`${id}text`}>{tx.whenSuitsYou}</label>
              <textarea
                className="input" id={`${id}text`} rows={3} maxLength={1000} required value={input} onChange={(e) => setInput(e.target.value)}
                placeholder={tx.chatExample}
              />
            </div>
          )}
          {props.followUpFrom && (
            <FollowUpConsent org={props.followUpFrom} checked={contact.followUpAllowed} onChange={(e) => setContact({ ...contact, followUpAllowed: e.target.checked })} />
          )}
          {mustWait}
          {problem}
          {emailQuestion.question || <button className="btn min-h-12 w-full text-base">{asking ? tx.sendMessage : tx.toQuestions}</button>}
          {notes}
        </div>
      </form>
    );
  }

  const closed = status === "BOOKED" || status === "CLOSED" || status === "AWAITING_APPROVAL";
  const lastAssistant = transcript.findLast((e) => e.role === "assistant");
  return (
    <div ref={fields} className="space-y-4">
      {mode !== "resume" && <h2 className="text-xl font-bold">{mode === "intake" ? tx.chatIntake : tx.chatNew}</h2>}
      <div ref={logRef} role="log" aria-label={tx.conversation} aria-busy={busy} tabIndex={0} className="max-h-[26rem] min-h-40 space-y-3 overflow-y-auto rounded-xl bg-raised p-3 sm:p-4">
        {transcript.map((e, i) =>
          e.role === "system" ? (
            <p key={i} className="px-4 text-center text-sm text-muted">{e.text}</p>
          ) : (
            <div key={i} className={`chat-bubble ${e.role === "customer" ? "ml-auto bg-accent text-on-accent" : "border border-line bg-surface"}`}>
              <span className="sr-only">{e.role === "customer" ? tx.message : tx.assistant} </span>
              {e.text}
              {e.proposals && e === lastAssistant && !closed && (
                <span className="mt-3 flex flex-wrap gap-2">
                  {e.proposals.map((p) => (
                    <button
                      key={p.start} type="button" className={`${picked?.includes(p.label) ? "btn" : "btn-secondary"} btn-sm`} aria-pressed={picked ? picked.includes(p.label) : undefined}
                      disabled={busy || (!!picked && picked.length >= MAX_SUGGESTIONS && !picked.includes(p.label))} onClick={() => choose(p.label)}
                    >
                      {p.label}
                    </button>
                  ))}
                  {asRequest && e.proposals.length > 1 && (
                    <span className="flex w-full flex-wrap items-center gap-3 pt-1">
                      {picked && (
                        <button type="button" className="btn btn-sm" disabled={busy || picked.length < 2} onClick={() => send(tx.iSuggest(picked.join("; ")))}>{tx.suggestThese(picked.length)}</button>
                      )}
                      <button type="button" className="link text-sm" disabled={busy} onClick={() => setPicked(picked ? null : [])}>{picked ? tx.suggestOne : tx.suggestSeveral}</button>
                    </span>
                  )}
                </span>
              )}
            </div>
          ),
        )}
        {busy && (
          <p className="chat-bubble typing border border-line bg-surface">
            <span className="sr-only">{tx.assistantTyping}</span>
            <i /><i /><i />
          </p>
        )}
      </div>

      {status === "BOOKED" && (
        <p className="font-medium text-good">
          {booking?.pending ? tx.requestSent : tx.bookedInChat}
          {booking && <> <a href={`/booking/${booking.manageToken}`} className="link">{booking.pending ? tx.viewRequest : tx.viewBooking}</a></>}
        </p>
      )}
      {status === "AWAITING_APPROVAL" && <p className="font-medium text-warn">{tx.waitingForHost}</p>}
      {!closed && mustWait}
      {problem}
      {!closed && (
        <form className="flex gap-2" onSubmit={submit}>
          <input className="input min-w-0 flex-1" aria-label={tx.yourAnswer} placeholder={tx.yourAnswer} autoComplete="off" maxLength={1000} value={input} onChange={(e) => setInput(e.target.value)} />
          <button className="btn" disabled={busy || !input.trim()}>{tx.send}</button>
        </form>
      )}
      {notes}
    </div>
  );
}
