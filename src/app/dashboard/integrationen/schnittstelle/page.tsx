import { CopyButton } from "@/components/ui/CopyButton";
import { Icon } from "@/components/ui/Icon";
import { WarmLink } from "@/components/ui/WarmLink";
import { appUrl } from "@/lib/appUrl";
import { addDays, mondayOf } from "@/lib/calendarGrid";
import { nowMs } from "@/lib/clock";
import { db } from "@/lib/db";
import { HOOKS, OPERATIONS, curl, fieldsOf, jsonSchema, type Field, type Operation, type Samples } from "@/lib/integrations/apiDocs";
import { BookingShape, CandidateShape, EventTypeShape, SlotShape } from "@/lib/integrations/apiShapes";
import { WEBHOOK_EVENT_LABEL, type WebhookEvent } from "@/lib/integrations/webhooks";
import { requireMember } from "@/lib/session";
import { dayInZone } from "@/lib/zone";

export const metadata = { title: "Schnittstelle" };

const ANSWERS = { Buchung: BookingShape, "Meeting-Typ": EventTypeShape, "Freie Zeit": SlotShape, "Wer übernehmen kann": CandidateShape };
const METHOD: Record<Operation["method"], string> = { GET: "bg-raised text-soft", POST: "bg-good-wash text-good", DELETE: "bg-bad-wash text-bad" };

const CHECK_SIGNATURE = `import { createHmac, timingSafeEqual } from "node:crypto";

// body ist der unveränderte Text der Anfrage, header die Kopfzeile X-Kalender-Signature
function isGenuine(body, header, secret) {
  const [, time, signature] = /^t=(\\d+),v1=([0-9a-f]{64})$/.exec(header) ?? [];
  if (!signature || Math.abs(Date.now() / 1000 - time) > 300) return false;
  const expected = createHmac("sha256", secret).update(\`\${time}.\${body}\`).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}`;

/** Anleitung zur REST-API und zu den Webhooks. Die Beispiele enthalten echte Kennungen und lassen sich so ausprobieren. */
export default async function ApiPage() {
  const { org, user } = await requireMember();
  const eventType = await db.eventType.findFirst({ where: { organizationId: org.id, active: true, archivedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true } });
  const base = appUrl();
  // Mittwoch nächster Woche, damit das Beispiel zum Buchen klappt
  const samples: Samples = { eventTypeId: eventType?.id ?? "MEETING_TYP", hostId: user.id, day: addDays(mondayOf(dayInZone(nowMs(), user.timeZone)), 9) };
  const description = `${base}/api/v1/openapi.json`;
  return (
    <div className="max-w-3xl space-y-10">
      <div>
        <WarmLink href="/dashboard/integrationen" className="link inline-flex items-center gap-1 text-sm">
          <Icon name="left" className="h-4 w-4" />
          Integrationen
        </WarmLink>
        <h1 className="page-title mt-3">Schnittstelle</h1>
        <p className="mt-1 text-soft">So lesen, buchen und ändern eigene Programme Termine, und so erfahren sie von Änderungen.</p>
      </div>

      <section className="card space-y-4 text-sm" aria-labelledby="start">
        <h2 id="start" className="section-title">So geht es los</h2>
        <ol className="list-decimal space-y-2 pl-5">
          <li>Lege unter <WarmLink href="/dashboard/integrationen#schluessel" className="link">Integrationen</WarmLink> einen API-Schlüssel an. Das können Inhaber und Admins. Für Auswertungen reicht einer, der nur lesen darf.</li>
          <li>Kopiere unten einen Befehl und setze den Schlüssel ein. Die Kennungen darin gehören schon zu {org.name}.</li>
          <li>In n8n fügst du den Befehl im Knoten „HTTP Request“ über „Import cURL“ ein.</li>
        </ol>
        <p className="text-soft">
          Programme wie Postman lesen alles auf einmal ein, als OpenAPI-Beschreibung: <code className="[overflow-wrap:anywhere]">{description}</code>
        </p>
        <CopyButton value={description} label="Adresse kopieren" />
        <ul className="list-disc space-y-1.5 border-t border-line pl-5 pt-4 text-soft">
          <li>Zeiten stehen im ISO-Format mit Zeitzone, zum Beispiel <code>{samples.day}T09:00:00Z</code>.</li>
          <li>Klappt etwas nicht, kommt ein Status ab 400 und der Grund als <code>error</code>.</li>
          <li>Erlaubt sind 600 Aufrufe pro Minute. Darüber kommt Status 429, und <code>Retry-After</code> nennt die Wartezeit in Sekunden.</li>
        </ul>
      </section>

      {Object.entries(OPERATIONS).map(([group, operations]) => (
        <section key={group} className="space-y-3" aria-label={group}>
          <h2 className="section-title">{group}</h2>
          {operations.map((op) => (
            <Box key={op.id} title={op.title} note={<><span className={`badge ${METHOD[op.method]}`}>{op.method}</span> <code className="[overflow-wrap:anywhere]">{op.path}</code></>}>
              <p><Text>{op.text}</Text></p>
              {(op.query ?? op.body) && <Fields fields={fieldsOf(jsonSchema((op.query ?? op.body)!))} />}
              {Object.entries(op.headers ?? {}).map(([name, text]) => (
                <p key={name}>Kopfzeile <code className="font-semibold">{name}</code>: <span className="text-soft"><Text>{text}</Text></span></p>
              ))}
              <Code value={curl(op, base, samples)} label="Befehl kopieren" />
            </Box>
          ))}
        </section>
      ))}

      <section className="space-y-3" aria-label="Antworten">
        <h2 className="section-title">Antworten</h2>
        <p className="text-sm text-soft">Das Ergebnis steht immer unter <code>data</code>.</p>
        {Object.entries(ANSWERS).map(([title, shape]) => (
          <Box key={title} title={title}>
            <Fields fields={fieldsOf(jsonSchema(shape))} answer />
          </Box>
        ))}
      </section>

      <section className="space-y-3" aria-label="Webhooks">
        <h2 className="section-title">Webhooks</h2>
        <p className="text-sm text-soft">
          Bei jedem Ereignis schickt die App eine Anfrage an deine Adresse, als POST mit <code>{"{ event, createdAt, data }"}</code>. Antwortet sie nicht mit
          einem Status 2xx, folgen bis zu sieben weitere Versuche innerhalb eines Tages. <code>X-Kalender-Delivery</code> bleibt dabei gleich. Ändert
          sich ein Gruppentermin für alle, kommt das Ereignis für jede Buchung einmal, immer mit derselben <code>groupId</code>.
        </p>
        <dl className="card divide-y divide-line py-2 text-sm">
          {Object.entries(HOOKS).map(([event, { text, shape }]) => (
            <div key={event} className="py-3">
              <dt className="font-semibold">{WEBHOOK_EVENT_LABEL[event as WebhookEvent]} <code className="ml-1 font-normal text-muted [overflow-wrap:anywhere]">{event}</code></dt>
              <dd className="mt-0.5 text-soft"><Text>{text}</Text> <DataOf shape={shape} /></dd>
            </div>
          ))}
        </dl>
        <Box title="Prüfen, ob ein Aufruf echt ist">
          <p>Jeder Aufruf ist mit dem Geheimnis des Webhooks unterschrieben. In Node.js prüfst du das so:</p>
          <Code value={CHECK_SIGNATURE} label="Code kopieren" />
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

function Fields({ fields, answer = false }: { fields: Field[]; answer?: boolean }) {
  return (
    <dl className="divide-y divide-line border-y border-line">
      {fields.map(({ name, type, required, text }) => (
        <div key={name} className="py-2.5">
          <dt className="flex flex-wrap items-baseline gap-x-2">
            <code className="font-semibold [overflow-wrap:anywhere]">{name}</code>
            <span className="text-xs text-muted [overflow-wrap:anywhere]">{type}</span>
            {!answer && required && <span className="text-xs font-semibold text-accent-text">nötig</span>}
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
function DataOf({ shape }: { shape: (typeof HOOKS)[WebhookEvent]["shape"] }) {
  const known = new Set(Object.keys(BookingShape.shape));
  const fields = Object.keys(shape.shape);
  const more = fields.filter((name) => !known.has(name));
  const isBooking = fields.includes("status");
  const names = (isBooking ? more : fields).map((name, i) => <span key={name}>{i > 0 && ", "}<code>{name}</code></span>);
  if (!isBooking) return <>In <code>data</code> stehen {names}.</>;
  return <>In <code>data</code> steht die Buchung{more.length > 0 && <>, dazu {names}</>}.</>;
}
