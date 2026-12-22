"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { BackButton } from "@/components/booking/BackButton";
import { t, type Anrede } from "@/lib/salutation";

type Entry = {
  role: "customer" | "assistant" | "system";
  text: string;
  at: string;
  proposals?: { start: string; label: string }[];
};
type Status = "OPEN" | "AWAITING_APPROVAL" | "BOOKED" | "DECLINED" | "CLOSED";

type Props =
  | { mode: "new"; org: string; event: string; anrede?: Anrede; onBack?: () => void }
  /** Pflicht-Vorabfragen vor der Buchung; start ist die vorab gewählte Zeit */
  | { mode: "intake"; org: string; event: string; start: string; startLabel: string; intro?: string; anrede?: Anrede; onBack?: () => void }
  | { mode: "resume"; token: string; anrede?: Anrede; initialTranscript: Entry[]; initialStatus: Status };

export function NegotiationChat(props: Props) {
  const tx = t(props.anrede);
  const timeZone = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, []);
  const [token, setToken] = useState<string | null>(props.mode === "resume" ? props.token : null);
  const [transcript, setTranscript] = useState<Entry[]>(props.mode === "resume" ? props.initialTranscript : []);
  const [status, setStatus] = useState<Status>(props.mode === "resume" ? props.initialStatus : "OPEN");
  const [contact, setContact] = useState({ name: "", email: "" });
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  // scrollIntoView liefert in neueren Browsern ein Promise; ein Effekt darf nur eine Aufräumfunktion zurückgeben
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [transcript, busy]);

  async function send(text: string) {
    // Vorabfragen starten ohne eigene Nachricht: der Assistent beginnt
    const autoStart = props.mode === "intake" && !token && !text;
    if ((!text.trim() && !autoStart) || busy) return;
    setBusy(true);
    setError(null);
    if (text) setTranscript((t) => [...t, { role: "customer", text, at: new Date().toISOString() }]);
    setInput("");
    try {
      const res = token
        ? await fetch(`/api/negotiations/${token}/messages`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ message: text }),
          })
        : await fetch("/api/negotiations", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              org: props.mode !== "resume" ? props.org : "",
              event: props.mode !== "resume" ? props.event : "",
              name: contact.name,
              email: contact.email,
              timeZone,
              message: text || undefined,
              start: props.mode === "intake" ? props.start : undefined,
            }),
          });
      const data = await res.json().catch(() => ({}));
      if (data.token) setToken(data.token);
      if (!res.ok) {
        setError(data.error ?? "Das hat nicht geklappt.");
        return;
      }
      setTranscript(data.transcript);
      setStatus(data.status);
    } catch {
      setError("Keine Verbindung. Bitte Internetverbindung prüfen und erneut versuchen.");
    } finally {
      setBusy(false);
    }
  }

  const needsContact = !token && (!contact.name || !/.+@.+\..+/.test(contact.email));
  const closed = status === "BOOKED" || status === "CLOSED" || status === "AWAITING_APPROVAL";
  const lastAssistant = [...transcript].reverse().find((e) => e.role === "assistant");

  return (
    <div className="flex h-full flex-col gap-4">
      {props.mode !== "resume" && props.onBack && !token && (
        <BackButton onClick={props.onBack}>{props.mode === "intake" ? "Andere Zeit wählen" : "Zurück zu den Zeiten"}</BackButton>
      )}
      {props.mode === "intake" ? (
        <div>
          <h2 className="text-xl font-bold">Noch ein paar Fragen vor der Buchung</h2>
          <p className="text-sm text-soft">
            Gewählt: <span className="font-medium">{props.startLabel}</span>.{" "}
            {props.intro || tx.intakeIntroDefault}
          </p>
        </div>
      ) : (
        <div>
          <h2 className="text-xl font-bold">Keine passende Zeit dabei?</h2>
          <p className="text-sm text-soft">
            {tx.negotiationIntro}
          </p>
        </div>
      )}

      {!token && (
        <div className="grid gap-3 sm:grid-cols-2">
          <input className="input" autoComplete="name" aria-label={tx.yourName} placeholder={tx.yourName} value={contact.name} onChange={(e) => setContact({ ...contact, name: e.target.value })} />
          <input className="input" type="email" autoComplete="email" aria-label={tx.yourEmail} placeholder={tx.yourEmail} value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} />
        </div>
      )}

      <div className="max-h-[420px] min-h-[160px] space-y-3 overflow-y-auto rounded-lg border border-line bg-raised p-3">
        {transcript.length === 0 && props.mode !== "intake" && (
          <p className="text-sm text-muted">z.B. „Nächste Woche nur vormittags, Donnerstag ginge auch abends.“</p>
        )}
        {transcript.length === 0 && props.mode === "intake" && !busy && (
          <div className="flex h-full flex-col items-start gap-2">
            <p className="text-sm text-muted">Bitte Name und E-Mail eingeben, dann geht es los.</p>
            <button
              type="button"
              className="btn"
              disabled={needsContact}
              onClick={() => send("")}
            >
              Weiter
            </button>
          </div>
        )}
        {transcript.map((e, i) =>
          e.role === "system" ? (
            <p key={i} className="text-center text-xs text-muted">{e.text}</p>
          ) : (
            <div key={i} className={`flex ${e.role === "customer" ? "justify-end" : "justify-start"}`}>
              <div
                className={`max-w-[85%] whitespace-pre-line rounded-2xl px-3 py-2 text-sm ${
                  e.role === "customer" ? "bg-accent text-on-accent" : "border border-line bg-surface"
                }`}
              >
                {e.text}
                {e.proposals && e === lastAssistant && !closed && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {e.proposals.map((p) => (
                      <button
                        key={p.start}
                        type="button"
                        disabled={busy}
                        className="btn-secondary btn-sm"
                        onClick={() => send(`Ich nehme ${p.label}.`)}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ),
        )}
        {busy && <p className="text-sm text-muted">Assistent schreibt…</p>}
        <div ref={endRef} />
      </div>

      {status === "BOOKED" && <p className="text-sm font-medium text-good">Termin gebucht. Die Einladung kommt per E-Mail.</p>}
      {status === "AWAITING_APPROVAL" && (
        <p className="text-sm font-medium text-warn">{tx.waitingForHost}</p>
      )}
      {error && <p className="text-sm text-bad">{error}</p>}

      {!closed && (props.mode !== "intake" || token) && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
        >
          <input
            className="input flex-1"
            value={input}
            maxLength={1000}
            disabled={busy || needsContact}
            placeholder={needsContact ? "Bitte zuerst Name und E-Mail eingeben" : props.mode === "intake" ? tx.yourAnswer : tx.whenSuitsYou}
            onChange={(e) => setInput(e.target.value)}
          />
          <button className="btn" disabled={busy || needsContact || !input.trim()}>
            Senden
          </button>
        </form>
      )}
    </div>
  );
}
