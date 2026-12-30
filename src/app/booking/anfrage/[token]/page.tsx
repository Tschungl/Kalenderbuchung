import { notFound } from "next/navigation";
import { Fact, Facts } from "@/components/Facts";
import { RequestAnswer } from "@/components/RequestAnswer";
import { TeamLanguage } from "@/components/TeamLanguage";
import { minutesOf } from "@/lib/bookable";
import type { BookingDetails } from "@/lib/bookingEffects";
import { statusLabel } from "@/lib/bookingStatus";
import { publicPlace } from "@/lib/conference";
import { answersBesides, readAnswers } from "@/lib/intake";
import { formatDateTime } from "@/lib/mail";
import { phoneLink } from "@/lib/phone";
import { findRequest, originalOf } from "@/lib/requests";
import { getT, openPageTitle } from "@/lib/teamLanguage";
import type { T } from "@/lib/texts/team";
import { APP_VIEWPORT } from "@/lib/theme";

export const viewport = APP_VIEWPORT;
export const generateMetadata = openPageTitle("Anfrage beantworten", "Answer request", { robots: { index: false } });

/**
 * Hierher führt der Link aus der Mail an die Gastgeber. Geantwortet wird über Buttons (POST),
 * damit Link-Vorschauen in Mailprogrammen nichts auslösen.
 */
export default async function RequestPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ lang?: string }> }) {
  const t = await getT((await searchParams).lang);
  const request = await findRequest({ approvalToken: (await params).token });
  if (!request) notFound();
  const open = request.status === "PENDING" && request.startTime > new Date();
  return (
    <TeamLanguage language={t.language}>
      <main className="app mx-auto max-w-xl px-4 py-8 sm:py-16">
        <div className="card space-y-6">{open ? <OpenRequest request={request} t={t} /> : <Answered request={request} t={t} />}</div>
      </main>
    </TeamLanguage>
  );
}

async function OpenRequest({ request, t }: { request: BookingDetails; t: T }) {
  const { eventType: et, host, attendees } = request;
  const original = await originalOf(request);
  const customer = attendees.find((a) => !a.isGuest) ?? attendees[0];
  const guests = attendees.filter((a) => a !== customer);
  const place = publicPlace(et);
  return (
    <>
      <div>
        <h1 className="page-title">{original ? t("Termin verschieben?", "Reschedule appointment?") : t("Neue Anfrage", "New request")}</h1>
        <p className="mt-1 text-soft">
          {original ? t(`${customer.name} möchte „${et.title}“ auf eine andere Zeit verschieben.`, `${customer.name} would like to reschedule “${et.title}” to another time.`) : t(`${customer.name} möchte „${et.title}“ buchen.`, `${customer.name} would like to book “${et.title}”.`)}
        </p>
      </div>
      <Facts>
        <Fact label={t("Wann", "When")}><span className="text-base font-bold">{formatDateTime(request.startTime, host.timeZone, t.locale)}</span></Fact>
        <Fact label={t("Dauer", "Duration")}>{minutesOf(request)}{t(" Minuten", " minutes")}</Fact>
        {place && <Fact label={t("Ort", "Location")}>{place}</Fact>}
        <Fact label={t("Kunde", "Customer")}>{customer.name}{customer.email && <>, <a className="link" href={`mailto:${customer.email}`}>{customer.email}</a></>}</Fact>
        {customer.company && <Fact label={t("Firma", "Company")}>{customer.company}</Fact>}
        {customer.phone && <Fact label={t("Telefon", "Phone")}><a className="link" href={phoneLink(customer.phone)}>{customer.phone}</a></Fact>}
        {guests.length > 0 && <Fact label={t("Gäste", "Guests")}>{guests.map((g) => (g.name === g.email ? g.email : `${g.name} (${g.email})`)).join(", ")}</Fact>}
        {request.notes && <Fact label={t("Anliegen", "Subject")}>{request.notes}</Fact>}
        {answersBesides(customer.phone, readAnswers(request.intakeAnswers)).map((a) => <Fact key={a.questionId} label={a.question}>{a.answer}</Fact>)}
      </Facts>
      <RequestAnswer request={request} customer={customer.name} timeZone={host.timeZone} t={t} />
    </>
  );
}

/** Beantwortete Anfragen zeigen keine Kundendaten mehr: Der Link liegt noch lange im Postfach. */
function Answered({ request, t }: { request: BookingDetails; t: T }) {
  const { status, eventType, startTime, host } = request;
  const title = status === "CONFIRMED" ? t("Bestätigt", "Confirmed") : status === "CANCELLED" ? t("Dieser Termin wurde abgesagt oder verschoben", "This appointment has been cancelled or rescheduled") : t(`Diese Anfrage ist ${status === "PENDING" ? "verfallen" : statusLabel(request).de}`, `This request has ${status === "PENDING" ? "expired" : `been ${statusLabel(request).en}`}`);
  return (
    <div>
      <h1 className="page-title">{title}</h1>
      <p className="mt-2">{t(`„${eventType.title}“ am ${formatDateTime(startTime, host.timeZone, t.locale)}`, `“${eventType.title}” on ${formatDateTime(startTime, host.timeZone, t.locale)}`)}</p>
      <p className="mt-1 text-soft">
        {status === "CONFIRMED" ? t("Der Termin steht im Kalender, der Kunde ist eingeladen.", "The appointment is in the calendar and the customer has been invited.") : t("Der Kunde weiß Bescheid. Du musst nichts weiter tun.", "The customer has been informed. You don’t need to do anything else.")}
      </p>
    </div>
  );
}
