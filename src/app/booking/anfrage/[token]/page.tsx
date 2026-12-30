import { notFound } from "next/navigation";
import { RequestAnswer } from "@/components/RequestAnswer";
import { minutesOf } from "@/lib/bookable";
import type { BookingDetails } from "@/lib/bookingEffects";
import { statusLabel } from "@/lib/bookingStatus";
import { publicPlace } from "@/lib/conference";
import { answersBesides, readAnswers } from "@/lib/intake";
import { formatDateTime } from "@/lib/mail";
import { phoneLink } from "@/lib/phone";
import { findRequest, originalOf } from "@/lib/requests";
import { APP_VIEWPORT } from "@/lib/theme";

export const viewport = APP_VIEWPORT;
export const metadata = { title: "Anfrage beantworten", robots: { index: false } };

/**
 * Hierher führt der Link aus der Mail an die Gastgeber. Geantwortet wird über Buttons (POST),
 * damit Link-Vorschauen in Mailprogrammen nichts auslösen.
 */
export default async function RequestPage({ params }: { params: Promise<{ token: string }> }) {
  const request = await findRequest({ approvalToken: (await params).token });
  if (!request) notFound();
  const open = request.status === "PENDING" && request.startTime > new Date();
  return (
    <main className="app mx-auto max-w-xl px-4 py-8 sm:py-16">
      <div className="card space-y-6">{open ? <OpenRequest request={request} /> : <Answered request={request} />}</div>
    </main>
  );
}

async function OpenRequest({ request }: { request: BookingDetails }) {
  const { eventType: et, host, attendees } = request;
  const original = await originalOf(request);
  const customer = attendees.find((a) => !a.isGuest) ?? attendees[0];
  const guests = attendees.filter((a) => a !== customer);
  const place = publicPlace(et);
  return (
    <>
      <div>
        <h1 className="page-title">{original ? "Termin verschieben?" : "Neue Anfrage"}</h1>
        <p className="mt-1 text-soft">
          {customer.name} möchte „{et.title}“ {original ? "auf eine andere Zeit verschieben" : "buchen"}.
        </p>
      </div>
      <dl className="grid gap-x-6 gap-y-3 text-sm [overflow-wrap:anywhere] sm:grid-cols-[auto_minmax(0,1fr)]">
        <Fact label="Wann"><span className="text-base font-bold">{formatDateTime(request.startTime, host.timeZone)}</span></Fact>
        <Fact label="Dauer">{minutesOf(request)} Minuten</Fact>
        {place && <Fact label="Ort">{place}</Fact>}
        <Fact label="Kunde">{customer.name}{customer.email && <>, <a className="link" href={`mailto:${customer.email}`}>{customer.email}</a></>}</Fact>
        {customer.phone && <Fact label="Telefon"><a className="link" href={phoneLink(customer.phone)}>{customer.phone}</a></Fact>}
        {guests.length > 0 && <Fact label="Gäste">{guests.map((g) => (g.name === g.email ? g.email : `${g.name} (${g.email})`)).join(", ")}</Fact>}
        {request.notes && <Fact label="Anliegen">{request.notes}</Fact>}
        {answersBesides(customer.phone, readAnswers(request.intakeAnswers)).map((a) => <Fact key={a.questionId} label={a.question}>{a.answer}</Fact>)}
      </dl>
      <RequestAnswer request={request} customer={customer.name} timeZone={host.timeZone} />
    </>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted max-sm:-mb-2.5">{label}</dt>
      <dd className="whitespace-pre-line">{children}</dd>
    </>
  );
}

/** Beantwortete Anfragen zeigen keine Kundendaten mehr: Der Link liegt noch lange im Postfach. */
function Answered({ request }: { request: BookingDetails }) {
  const { status, eventType, startTime, host } = request;
  const title = status === "CONFIRMED" ? "Bestätigt" : status === "CANCELLED" ? "Dieser Termin wurde abgesagt oder verschoben" : `Diese Anfrage ist ${status === "PENDING" ? "verfallen" : statusLabel(request)}`;
  return (
    <div>
      <h1 className="page-title">{title}</h1>
      <p className="mt-2">„{eventType.title}“ am {formatDateTime(startTime, host.timeZone)}</p>
      <p className="mt-1 text-soft">
        {status === "CONFIRMED" ? "Der Termin steht im Kalender, der Kunde ist eingeladen." : "Der Kunde weiß Bescheid. Du musst nichts weiter tun."}
      </p>
    </div>
  );
}
