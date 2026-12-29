"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { BackButton } from "@/components/booking/BackButton";
import { PrivacyNote } from "@/components/booking/PrivacyNote";
import { fromLink, postJson } from "@/components/booking/request";
import { useEarlyInput } from "@/components/ui/useEarlyInput";
import type { Booked } from "@/lib/bookedResult";
import { t, type Anrede } from "@/lib/salutation";

type Entry = {
  role: "customer" | "assistant" | "system";
  text: string;
  at: string;
  proposals?: { start: string; label: string }[];
};
type Status = "OPEN" | "AWAITING_APPROVAL" | "BOOKED" | "DECLINED" | "CLOSED";
type Turn = { token?: string; transcript: Entry[]; status: Status; booked?: Booked };

type Start = { org: string; event: string; onBack: () => void; onBooked: (result: Booked) => void };
type Props = { anrede?: Anrede; privacyUrl?: string | null } & (
  /** Keine freie Zeit passt */
  | ({ mode: "new" } & Start)
  /** Fragen vor der Buchung; start ist die vorab gewählte Zeit */
  | ({ mode: "intake"; start: string; startLabel: string; intro?: string } & Start)
  /** Link aus der Mail: dort weitermachen, wo das Gespräch stand */
  | { mode: "resume"; token: string; initialTranscript: Entry[]; initialStatus: Status; booking?: Pick<Booked, "manageToken" | "pending"> }
);

export function NegotiationChat(props: Props) {
  const { mode, anrede, privacyUrl } = props;
  const tx = t(anrede);
  const timeZone = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, []);
  const [token, setToken] = useState(mode === "resume" ? props.token : null);
  const [transcript, setTranscript] = useState<Entry[]>(mode === "resume" ? props.initialTranscript : []);
  const [status, setStatus] = useState<Status>(mode === "resume" ? props.initialStatus : "OPEN");
  const [booking, setBooking] = useState(mode === "resume" ? props.booking : undefined);
  const [contact, setContact] = useState(() => (mode === "resume" ? { name: "", email: "" } : { name: fromLink("name"), email: fromLink("email") }));
  const [input, setInput] = useState("");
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
    const before = transcript;
    if (text) setTranscript([...before, { role: "customer", text, at: new Date().toISOString() }]);
    const failed = "Das hat nicht geklappt. Bitte noch einmal versuchen.";
    const res =
      token || mode === "resume"
        ? await postJson<Turn>(`/api/negotiations/${token}/messages`, { message: text }, failed)
        : await postJson<Turn>(
            "/api/negotiations",
            { org: props.org, event: props.event, ...contact, timeZone, message: text || undefined, start: mode === "intake" ? props.start : undefined },
            failed,
          );
    setBusy(false);
    if (!res.ok) {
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

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (input.trim() || (mode === "intake" && !token)) void send(input.trim());
  };
  const problem = error && <p role="alert" className="rounded-lg bg-bad-wash p-3 text-sm text-bad">{error}</p>;
  // Wer mit einer KI schreibt, muss das von Anfang an wissen (Art. 50 KI-Verordnung)
  const notes = (
    <div className="space-y-1 text-xs text-muted">
      <p>{tx.aiNotice}</p>
      <PrivacyNote url={privacyUrl} anrede={anrede} />
    </div>
  );

  if (mode !== "resume" && !token && !busy) {
    const asking = mode === "new";
    return (
      <form className="max-w-md" onSubmit={submit}>
        <BackButton onClick={props.onBack}>{asking ? "Zurück zu den Zeiten" : "Andere Zeit wählen"}</BackButton>
        <h2 className="text-xl font-bold">{asking ? "Keine passende Zeit dabei?" : "Noch ein paar Fragen vor der Buchung"}</h2>
        <p className="mt-1 text-soft">
          {!asking && <>Gewählt: <span className="font-medium text-ink">{props.startLabel}</span>. </>}
          {asking ? tx.negotiationIntro : props.intro || tx.intakeIntroDefault}
        </p>
        <div className="mt-5 space-y-4">
          <div>
            <label className="label" htmlFor={`${id}name`}>Name</label>
            <input className="input" id={`${id}name`} autoComplete="name" maxLength={120} required value={contact.name} onChange={(e) => setContact({ ...contact, name: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor={`${id}email`}>E-Mail</label>
            <input className="input" id={`${id}email`} type="email" autoComplete="email" inputMode="email" required value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} />
          </div>
          {asking && (
            <div>
              <label className="label" htmlFor={`${id}text`}>{tx.whenSuitsYou}</label>
              <textarea
                className="input" id={`${id}text`} rows={3} maxLength={1000} required value={input} onChange={(e) => setInput(e.target.value)}
                placeholder="z.B. nächste Woche nur vormittags, Donnerstag ginge auch abends"
              />
            </div>
          )}
          {problem}
          <button className="btn min-h-12 w-full text-base">{asking ? "Nachricht senden" : "Weiter zu den Fragen"}</button>
          {notes}
        </div>
      </form>
    );
  }

  const closed = status === "BOOKED" || status === "CLOSED" || status === "AWAITING_APPROVAL";
  const lastAssistant = transcript.findLast((e) => e.role === "assistant");
  return (
    <div ref={fields} className="space-y-4">
      {mode !== "resume" && <h2 className="text-xl font-bold">{mode === "intake" ? "Fragen vor der Buchung" : "Passende Zeit finden"}</h2>}
      <div ref={logRef} role="log" aria-label="Gespräch" aria-busy={busy} tabIndex={0} className="max-h-[26rem] min-h-40 space-y-3 overflow-y-auto rounded-xl bg-raised p-3 sm:p-4">
        {transcript.map((e, i) =>
          e.role === "system" ? (
            <p key={i} className="px-4 text-center text-sm text-muted">{e.text}</p>
          ) : (
            <div key={i} className={`chat-bubble ${e.role === "customer" ? "ml-auto bg-accent text-on-accent" : "border border-line bg-surface"}`}>
              <span className="sr-only">{e.role === "customer" ? "Nachricht: " : "KI-Assistent: "}</span>
              {e.text}
              {e.proposals && e === lastAssistant && !closed && (
                <span className="mt-3 flex flex-wrap gap-2">
                  {e.proposals.map((p) => (
                    <button key={p.start} type="button" disabled={busy} className="btn-secondary btn-sm" onClick={() => send(`Ich nehme ${p.label}.`)}>
                      {p.label}
                    </button>
                  ))}
                </span>
              )}
            </div>
          ),
        )}
        {busy && (
          <p className="chat-bubble typing border border-line bg-surface">
            <span className="sr-only">KI-Assistent schreibt…</span>
            <i /><i /><i />
          </p>
        )}
      </div>

      {status === "BOOKED" && (
        <p className="font-medium text-good">
          {booking?.pending ? tx.requestSent : "Termin gebucht. Die Einladung kommt per E-Mail."}
          {booking && <> <a href={`/booking/${booking.manageToken}`} className="link">{booking.pending ? "Anfrage" : "Termin"} ansehen</a></>}
        </p>
      )}
      {status === "AWAITING_APPROVAL" && <p className="font-medium text-warn">{tx.waitingForHost}</p>}
      {problem}
      {!closed && (
        <form className="flex gap-2" onSubmit={submit}>
          <input className="input min-w-0 flex-1" aria-label={tx.yourAnswer} placeholder={tx.yourAnswer} autoComplete="off" maxLength={1000} value={input} onChange={(e) => setInput(e.target.value)} />
          <button className="btn" disabled={busy || !input.trim()}>Senden</button>
        </form>
      )}
      {notes}
    </div>
  );
}
