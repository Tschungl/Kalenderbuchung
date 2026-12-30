import { CopyButton } from "@/components/ui/CopyButton";
import { Icon } from "@/components/ui/Icon";
import { WarmLink } from "@/components/ui/WarmLink";
import { appUrl } from "@/lib/appUrl";
import { addDays, mondayOf } from "@/lib/calendarGrid";
import { nowMs } from "@/lib/clock";
import { db } from "@/lib/db";
import { HOOKS, OPERATIONS, TAGS, curl, fieldsOf, jsonSchema, type Field, type Operation, type Samples } from "@/lib/integrations/apiDocs";
import { BookingShape, CandidateShape, EventTypeShape, SlotShape } from "@/lib/integrations/apiShapes";
import { WEBHOOK_EVENT_LABEL, type WebhookEvent } from "@/lib/integrations/webhooks";
import { requireMember } from "@/lib/session";
import { getT, pageTitle } from "@/lib/teamLanguage";
import { both, type T } from "@/lib/texts/team";
import { dayInZone } from "@/lib/zone";

export const generateMetadata = pageTitle("Schnittstelle", "API");

const ANSWERS = [
  [both("Buchung", "Booking"), BookingShape],
  [both("Meeting-Typ", "Meeting type"), EventTypeShape],
  [both("Freie Zeit", "Free time"), SlotShape],
  [both("Wer übernehmen kann", "Who can take over"), CandidateShape],
] as const;
const METHOD: Record<Operation["method"], string> = { GET: "bg-raised text-soft", POST: "bg-good-wash text-good", DELETE: "bg-bad-wash text-bad" };

const checkSignature = (t: T) => `import { createHmac, timingSafeEqual } from "node:crypto";

// ${t("body ist der unveränderte Text der Anfrage, header die Kopfzeile X-Kalender-Signature", "body is the unchanged text of the request, header is the X-Kalender-Signature header")}
function isGenuine(body, header, secret) {
  const [, time, signature] = /^t=(\\d+),v1=([0-9a-f]{64})$/.exec(header) ?? [];
  if (!signature || Math.abs(Date.now() / 1000 - time) > 300) return false;
  const expected = createHmac("sha256", secret).update(\`\${time}.\${body}\`).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}`;

/** Anleitung zur REST-API und zu den Webhooks. Die Beispiele enthalten echte Kennungen und lassen sich so ausprobieren. */
export default async function ApiPage() {
  const t = await getT();
  const { org, user } = await requireMember();
  const eventType = await db.eventType.findFirst({ where: { organizationId: org.id, active: true, archivedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true } });
  const base = appUrl();
  // Mittwoch nächster Woche, damit das Beispiel zum Buchen klappt
  const samples: Samples = { eventTypeId: eventType?.id ?? t("MEETING_TYP", "MEETING_TYPE"), hostId: user.id, day: addDays(mondayOf(dayInZone(nowMs(), user.timeZone)), 9) };
  const description = `${base}/api/v1/openapi.json${t("", "?lang=en")}`;
  return (
    <div className="max-w-3xl space-y-10">
      <div>
        <WarmLink href="/dashboard/integrationen" className="link inline-flex items-center gap-1 text-sm">
          <Icon name="left" className="h-4 w-4" />
          {t("Integrationen", "Integrations")}
        </WarmLink>
        <h1 className="page-title mt-3">{t("Schnittstelle", "API")}</h1>
        <p className="mt-1 text-soft">{t("So lesen, buchen und ändern eigene Programme Termine, und so erfahren sie von Änderungen.", "This is how your own programs read, book and change appointments, and how they learn about changes.")}</p>
      </div>

      <section className="card space-y-4 text-sm" aria-labelledby="start">
        <h2 id="start" className="section-title">{t("So geht es los", "Getting started")}</h2>
        <ol className="list-decimal space-y-2 pl-5">
          <li>{t("Lege unter ", "Create an API key under ")}<WarmLink href="/dashboard/integrationen#schluessel" className="link">{t("Integrationen", "Integrations")}</WarmLink>{t(" einen API-Schlüssel an. Das können Inhaber und Admins. Für Auswertungen reicht einer, der nur lesen darf.", ". Owners and admins can do this. For reports, a read-only key is enough.")}</li>
          <li>{t("Kopiere unten einen Befehl und setze den Schlüssel ein. Die Kennungen darin gehören schon zu ", "Copy a command below and insert the key. The IDs in it already belong to ")}{org.name}.</li>
          <li>{t("In n8n fügst du den Befehl im Knoten „HTTP Request“ über „Import cURL“ ein.", "In n8n, paste the command into the “HTTP Request” node using “Import cURL”.")}</li>
        </ol>
        <p className="text-soft">
          {t("Programme wie Postman lesen alles auf einmal ein, als OpenAPI-Beschreibung: ", "Programs such as Postman can import everything at once as an OpenAPI description: ")}<code className="[overflow-wrap:anywhere]">{description}</code>
        </p>
        <CopyButton value={description} label={t("Adresse kopieren", "Copy address")} />
        <ul className="list-disc space-y-1.5 border-t border-line pl-5 pt-4 text-soft">
          <li>{t("Zeiten stehen im ISO-Format mit Zeitzone, zum Beispiel ", "Times are in ISO format with a time zone, for example ")}<code>{samples.day}T09:00:00Z</code>.</li>
          <li>{t("Klappt etwas nicht, kommt ein Status ab 400 und der Grund als ", "If something goes wrong, you get a status of 400 or above and the reason as ")}<code>error</code>.</li>
          <li>{t("Erlaubt sind 600 Aufrufe pro Minute. Darüber kommt Status 429, und ", "600 calls per minute are allowed. Beyond that, you get status 429, and ")}<code>Retry-After</code>{t(" nennt die Wartezeit in Sekunden.", " gives the waiting time in seconds.")}</li>
        </ul>
      </section>

      {Object.entries(OPERATIONS).map(([group, operations]) => (
        <section key={group} className="space-y-3" aria-label={t(TAGS[group])}>
          <h2 className="section-title">{t(TAGS[group])}</h2>
          {operations.map((op) => (
            <Box key={op.id} title={t(op.title)} note={<><span className={`badge ${METHOD[op.method]}`}>{op.method}</span> <code className="[overflow-wrap:anywhere]">{op.path}</code></>}>
              <p><Text>{t(op.text)}</Text></p>
              {(op.query ?? op.body) && <Fields fields={fieldsOf(jsonSchema((op.query ?? op.body)!, t), t)} />}
              {Object.entries(op.headers ?? {}).map(([name, text]) => (
                <p key={name}>{t("Kopfzeile ", "Header ")}<code className="font-semibold">{name}</code>: <span className="text-soft"><Text>{t(text)}</Text></span></p>
              ))}
              <Code value={curl(op, base, samples, t)} label={t("Befehl kopieren", "Copy command")} />
            </Box>
          ))}
        </section>
      ))}

      <section className="space-y-3" aria-label={t("Antworten", "Responses")}>
        <h2 className="section-title">{t("Antworten", "Responses")}</h2>
        <p className="text-sm text-soft">{t("Das Ergebnis steht immer unter ", "The result is always under ")}<code>data</code>.</p>
        {ANSWERS.map(([title, shape]) => (
          <Box key={title.en} title={t(title)}>
            <Fields fields={fieldsOf(jsonSchema(shape, t), t)} answer />
          </Box>
        ))}
      </section>

      <section className="space-y-3" aria-label={t("Webhooks", "Webhooks")}>
        <h2 className="section-title">{t("Webhooks", "Webhooks")}</h2>
        <p className="text-sm text-soft">
          {t("Bei jedem Ereignis schickt die App eine Anfrage an deine Adresse, als POST mit ", "For each event, the app sends a request to your address, as a POST with ")}<code>{"{ event, createdAt, data }"}</code>{t(". Antwortet sie nicht mit einem Status 2xx, folgen bis zu sieben weitere Versuche innerhalb eines Tages. ", ". If the response is not a 2xx status, up to seven more attempts follow within a day. ")}<code>X-Kalender-Delivery</code>{t(" bleibt dabei gleich. Ändert sich ein Gruppentermin für alle, kommt das Ereignis für jede Buchung einmal, immer mit derselben ", " stays the same throughout. If a group appointment changes for everyone, the event is sent once for each booking, always with the same ")}<code>groupId</code>.
        </p>
        <dl className="card divide-y divide-line py-2 text-sm">
          {Object.entries(HOOKS).map(([event, { text, shape }]) => (
            <div key={event} className="py-3">
              <dt className="font-semibold">{t(WEBHOOK_EVENT_LABEL[event as WebhookEvent])} <code className="ml-1 font-normal text-muted [overflow-wrap:anywhere]">{event}</code></dt>
              <dd className="mt-0.5 text-soft"><Text>{t(text)}</Text> <DataOf shape={shape} /></dd>
            </div>
          ))}
        </dl>
        <Box title={t("Prüfen, ob ein Aufruf echt ist", "Check that a call is genuine")}>
          <p>{t("Jeder Aufruf ist mit dem Geheimnis des Webhooks unterschrieben. In Node.js prüfst du das so:", "Every call is signed with the webhook’s secret. In Node.js, you check it like this:")}</p>
          <Code value={checkSignature(t)} label={t("Code kopieren", "Copy code")} />
        </Box>
      </section>
    </div>
  );
}

function Box({ title, note, children }: { title: string; note?: React.ReactNode; children: React.ReactNode }) {
  return (
    <details className="card group p-0">
      <summary className="flex list-none items-center gap-3 p-4 [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-semibold">{title}</span>
          {note && <span className="flex min-w-0 items-center gap-2 text-sm text-muted">{note}</span>}
        </span>
        <Icon name="down" className="h-5 w-5 text-muted transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-4 border-t border-line p-4 text-sm">{children}</div>
    </details>
  );
}

/** Wörter in `…` sind Namen von Feldern und Werten */
const Text = ({ children }: { children: string }) => children.split("`").map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part));

async function Fields({ fields, answer = false }: { fields: Field[]; answer?: boolean }) {
  const t = await getT();
  return (
    <dl className="divide-y divide-line border-y border-line">
      {fields.map(({ name, type, required, text }) => (
        <div key={name} className="py-2.5">
          <dt className="flex flex-wrap items-baseline gap-x-2">
            <code className="font-semibold [overflow-wrap:anywhere]">{name}</code>
            <span className="text-xs text-muted [overflow-wrap:anywhere]">{type}</span>
            {!answer && required && <span className="text-xs font-semibold text-accent-text">{t("nötig", "required")}</span>}
          </dt>
          {text && <dd className="mt-0.5 text-soft"><Text>{text}</Text></dd>}
        </div>
      ))}
    </dl>
  );
}

function Code({ value, label }: { value: string; label: string }) {
  return (
    <div>
      <pre className="mb-2 overflow-x-auto rounded-lg bg-raised p-3 text-xs leading-relaxed" tabIndex={0}><code>{value}</code></pre>
      <CopyButton value={value} label={label} />
    </div>
  );
}

/** Was in `data` steht: eine Buchung, was dazukommt, oder nur die genannten Felder */
async function DataOf({ shape }: { shape: (typeof HOOKS)[WebhookEvent]["shape"] }) {
  const t = await getT();
  const known = new Set(Object.keys(BookingShape.shape));
  const fields = Object.keys(shape.shape);
  const more = fields.filter((name) => !known.has(name));
  const isBooking = fields.includes("status");
  const names = (isBooking ? more : fields).map((name, i) => <span key={name}>{i > 0 && ", "}<code>{name}</code></span>);
  if (!isBooking) return <>{t("In ", "In ")}<code>data</code>{t(" stehen ", " you will find ")}{names}.</>;
  return <>{t("In ", "In ")}<code>data</code>{t(" steht die Buchung", " you will find the booking")}{more.length > 0 && <>{t(", dazu ", ", plus ")}{names}</>}.</>;
}
