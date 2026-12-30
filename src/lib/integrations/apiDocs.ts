import { z } from "zod";
import { appUrl } from "@/lib/appUrl";
import {
  ApprovalShape, BookingShape, BookingsQuery, CancelQuery, CandidateShape, CreateBody, DeclineBody, EventTypeShape,
  HookBookingShape, MovedShape, NoShowBody, ReassignBody, ReassignedShape, RescheduleBody, SlotShape, SlotsQuery,
} from "./apiShapes";
import { WEBHOOK_EVENT_LABEL, type WebhookEvent } from "./webhooks";

/**
 * Beschreibt die REST-API: für Programme als OpenAPI-Dokument, für Menschen als Anleitung im Dashboard. Welche Felder es
 * gibt, steht in apiShapes.ts. Dass keine Route fehlt und die Antworten stimmen, prüfen die Tests.
 */

/** Werte für die Beispiele, auf der Anleitung echte Kennungen der Organisation */
export type Samples = { eventTypeId: string; hostId: string; day: string };

export type Operation = {
  id: string;
  method: "GET" | "POST" | "DELETE";
  path: string;
  title: string;
  text: string;
  query?: z.ZodObject;
  body?: z.ZodObject;
  /** Zusätzliche Kopfzeilen, die ein Aufruf haben darf, mit Erklärung */
  headers?: Record<string, string>;
  /** Beispiel für `query` oder `body` */
  sample?: (s: Samples) => Record<string, unknown>;
  created?: true;
  answer: z.ZodType;
  /** Liefert die Antwort in Teilen */
  paged?: true;
};

export const OPERATIONS: Record<string, Operation[]> = {
  "Meeting-Typen und Zeiten": [
    { id: "listEventTypes", method: "GET", path: "/event-types", title: "Meeting-Typen", text: "Alle Meeting-Typen mit Gastgebern und eigenen Fragen.", answer: z.array(EventTypeShape) },
    {
      id: "listSlots", method: "GET", path: "/slots", title: "Freie Zeiten", text: "Was Kunden auf der Buchungsseite zur Auswahl sehen, höchstens sechs Wochen auf einmal.",
      query: SlotsQuery, sample: ({ eventTypeId, day }) => ({ eventTypeId, from: `${day}T00:00:00Z`, to: `${day}T23:59:00Z` }), answer: z.array(SlotShape),
    },
  ],
  Buchungen: [
    {
      id: "listBookings", method: "GET", path: "/bookings", title: "Buchungen lesen", text: "Nach Beginn sortiert. Steht in der Antwort ein `nextCursor`, gibt es noch mehr.",
      query: BookingsQuery, sample: ({ day }) => ({ from: day, status: "CONFIRMED" }), answer: z.array(BookingShape), paged: true,
    },
    {
      id: "createBooking", method: "POST", path: "/bookings", title: "Termin buchen", text: "Bucht wie die Buchungsseite, mit allen Prüfungen und Mails. Verlangt der Meeting-Typ eine Bestätigung, ist das Ergebnis eine Anfrage.",
      body: CreateBody, sample: ({ eventTypeId, day }) => ({ eventTypeId, start: `${day}T09:00:00Z`, name: "Kim Muster", email: "kim@example.com" }), created: true, answer: BookingShape,
      headers: { "Idempotency-Key": "Damit darfst du es gefahrlos noch einmal versuchen, wenn keine Antwort kam: Steht der Termin schon, kommt er zurück, und es entsteht kein zweiter. Nimm für jede Buchung eine eigene Kennung, in n8n zum Beispiel `{{ $execution.id }}`." },
    },
    { id: "getBooking", method: "GET", path: "/bookings/{id}", title: "Eine Buchung lesen", text: "Mit dem aktuellen Stand.", answer: BookingShape },
    {
      id: "rescheduleBooking", method: "POST", path: "/bookings/{id}/reschedule", title: "Verschieben", text: "Liefert eine neue Buchung, die alte ist danach abgesagt. Bei einem Gruppentermin zieht nur dieser eine Kunde um.",
      body: RescheduleBody, sample: ({ day }) => ({ start: `${day}T10:00:00Z` }), created: true, answer: BookingShape,
    },
    {
      id: "cancelBooking", method: "DELETE", path: "/bookings/{id}", title: "Absagen", text: "Der Eintrag im Kalender verschwindet, und alle Beteiligten bekommen eine Mail. Bei einem Gruppentermin fällt nur dieser eine Kunde weg.",
      query: CancelQuery, sample: () => ({ reason: "Krankheit" }), answer: BookingShape,
    },
    {
      id: "markNoShow", method: "POST", path: "/bookings/{id}/no-show", title: "Nicht erschienen", text: "Vermerkt, dass der Kunde nicht gekommen ist. Das geht, sobald der Termin begonnen hat.",
      body: NoShowBody, sample: () => ({ noShow: true }), answer: BookingShape,
    },
  ],
  "Im Team übergeben": [
    { id: "listCandidates", method: "GET", path: "/bookings/{id}/candidates", title: "Wer kann übernehmen?", text: "Alle aus dem Team, zuerst wer Zeit hat. Gefragt werden dafür die Kalender.", answer: z.array(CandidateShape) },
    {
      id: "reassignBooking", method: "POST", path: "/bookings/{id}/reassign", title: "Übergeben", text: "Zeit und Buchungsnummer bleiben, alle Beteiligten bekommen eine Mail. Ein Gruppentermin wechselt als Ganzes.",
      body: ReassignBody, sample: ({ hostId }) => ({ hostId, note: "Danke, dass du einspringst!" }), answer: BookingShape,
    },
  ],
  Anfragen: [
    { id: "confirmBooking", method: "POST", path: "/bookings/{id}/confirm", title: "Bestätigen", text: "Aus der Anfrage wird ein fester Termin.", answer: BookingShape },
    { id: "declineBooking", method: "POST", path: "/bookings/{id}/decline", title: "Ablehnen", text: "Der Kunde bekommt eine Mail.", body: DeclineBody, sample: () => ({ reason: "An dem Tag sind wir auf einer Messe." }), answer: BookingShape },
  ],
};

export const HOOKS: Record<WebhookEvent, { shape: z.ZodObject; text: string }> = {
  "booking.requested": { shape: HookBookingShape, text: "Ein Kunde möchte einen Termin, der erst bestätigt werden muss." },
  "booking.created": { shape: HookBookingShape, text: "Ein Termin steht fest. Nach einer Anfrage kommt das Ereignis mit der Zusage." },
  "booking.declined": { shape: BookingShape, text: "Aus einer Anfrage wird nichts." },
  "booking.cancelled": { shape: BookingShape, text: "Ein Termin fällt aus." },
  "booking.rescheduled": { shape: MovedShape, text: "Ein Termin hat eine neue Zeit. Dazu kommen `booking.created` für die neue und `booking.cancelled` für die alte Buchung. Verschiebt ihn jemand direkt im Kalender, bleibt es dieselbe Buchung, und es kommt nur dieses Ereignis." },
  "booking.reassigned": { shape: ReassignedShape, text: "Jemand anderes aus dem Team hat den Termin übernommen." },
  "booking.no_show": { shape: HookBookingShape, text: "Der Kunde ist nicht erschienen, oder der Vermerk wurde zurückgenommen." },
  "negotiation.approval_requested": { shape: ApprovalShape, text: "Der KI-Assistent braucht eine Freigabe für eine Zeit außerhalb der Regeln." },
};

/** Unter diesem Namen steht eine Antwort im Dokument nur einmal. */
const NAMES = new Map<unknown, string>([[BookingShape, "Booking"], [EventTypeShape, "EventType"], [SlotShape, "Slot"], [CandidateShape, "Candidate"]]);

export type JsonSchema = {
  type?: string | string[];
  format?: string;
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  enum?: unknown[];
  anyOf?: JsonSchema[];
  default?: unknown;
  $ref?: string;
};

/** Genau so, wie ein Programm die Daten schickt oder bekommt. Mit `link` steht statt der bekannten Antworten nur ihr Name. */
export function jsonSchema(shape: z.ZodType, { link = false } = {}): JsonSchema {
  const { $schema: _, ...schema } = z.toJSONSchema(shape, {
    io: "input",
    override: ({ zodSchema, jsonSchema, path }) => {
      const name = link && path.length > 0 && NAMES.get(zodSchema);
      if (!name) return;
      for (const key of Object.keys(jsonSchema)) delete jsonSchema[key];
      jsonSchema.$ref = `#/components/schemas/${name}`;
    },
  });
  return schema as JsonSchema;
}

const json = (schema: unknown) => ({ content: { "application/json": { schema } } });
const PROBLEMS = {
  400: "Etwas stimmt an den Angaben nicht, `error` sagt was.",
  401: "Der Schlüssel fehlt, gilt nicht oder ist abgelaufen.",
  403: "Der Schlüssel darf nur lesen.",
  404: "Das gibt es nicht, oder es gehört einer anderen Organisation.",
  409: "Das geht gerade nicht, zum Beispiel weil die Zeit inzwischen vergeben ist.",
  429: "Zu viele Aufrufe. `Retry-After` nennt die Sekunden bis zum nächsten Versuch.",
  502: "Der Kalender des Gastgebers antwortet nicht. Später noch einmal versuchen.",
};

function describe(op: Operation, tag: string) {
  const answer = z.object({ data: op.answer, ...(op.paged && { nextCursor: z.string().nullable().describe("Für den nächsten Aufruf, `null` = das war alles") }) });
  const query = op.query && jsonSchema(op.query);
  return {
    operationId: op.id,
    tags: [tag],
    summary: op.title,
    description: op.text,
    parameters: [
      ...(op.path.includes("{id}") ? [{ name: "id", in: "path", required: true, description: "Kennung der Buchung", schema: { type: "string" } }] : []),
      ...Object.entries(query?.properties ?? {}).map(([name, { description, ...schema }]) => ({ name, in: "query", required: !!query!.required?.includes(name), description, schema })),
      ...Object.entries(op.headers ?? {}).map(([name, description]) => ({ name, in: "header", required: false, description, schema: { type: "string", maxLength: 255 } })),
    ],
    ...(op.body && { requestBody: { required: !!jsonSchema(op.body).required?.length, ...json(jsonSchema(op.body)) } }),
    responses: {
      [op.created ? 201 : 200]: { description: "Hat geklappt", ...json(jsonSchema(answer, { link: true })) },
      // Lesen darf jeder Schlüssel
      ...Object.fromEntries(Object.keys(PROBLEMS).filter((status) => op.method !== "GET" || status !== "403").map((status) => [status, { $ref: `#/components/responses/${status}` }])),
    },
  };
}

/** OpenAPI 3.1, https://spec.openapis.org/oas/v3.1.1.html */
export function openApi() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const [tag, operations] of Object.entries(OPERATIONS)) {
    for (const op of operations) (paths[op.path] ??= {})[op.method.toLowerCase()] = describe(op, tag);
  }
  const hook = (event: string, { shape, text }: (typeof HOOKS)[WebhookEvent]) => ({
    post: {
      operationId: event.replace(/[._](\w)/g, (_, letter: string) => letter.toUpperCase()),
      summary: WEBHOOK_EVENT_LABEL[event as WebhookEvent],
      description: text,
      requestBody: json(jsonSchema(z.object({ event: z.literal(event), createdAt: z.string().meta({ format: "date-time" }), data: shape }), { link: true })),
      responses: { "2XX": { description: "Angekommen. Bei jeder anderen Antwort folgen weitere Versuche." } },
    },
  });
  return {
    openapi: "3.1.1",
    info: { title: "Kalenderbuchung", version: "1.0.0", description: "Termine lesen, buchen und ändern. Der Schlüssel kommt aus dem Dashboard unter „Integrationen“." },
    servers: [{ url: `${appUrl()}/api/v1` }],
    security: [{ key: [] }],
    tags: Object.keys(OPERATIONS).map((name) => ({ name })),
    paths,
    webhooks: Object.fromEntries(Object.entries(HOOKS).map(([event, details]) => [event, hook(event, details)])),
    components: {
      securitySchemes: { key: { type: "http", scheme: "bearer", description: "API-Schlüssel, beginnt mit kb_" } },
      schemas: {
        ...Object.fromEntries([...NAMES].map(([shape, name]) => [name, jsonSchema(shape as z.ZodType)])),
        Error: { type: "object", required: ["error"], properties: { error: { type: "string" }, issues: { type: "array", items: { type: "object" } } } },
      },
      responses: Object.fromEntries(Object.entries(PROBLEMS).map(([status, description]) => [status, { description, ...json({ $ref: "#/components/schemas/Error" }) }])),
    },
  };
}

export type Field = { name: string; type: string; required: boolean; text?: string };

const typeOf = ({ type, format, enum: values, items, anyOf }: JsonSchema): string => {
  if (values) return values.map((v) => JSON.stringify(v)).join(" | ");
  if (anyOf) return [...new Set(anyOf.map(typeOf))].join(" | ");
  if (type === "array") return `${typeOf(items ?? {}).replace(/^(.* \| .*)$/, "($1)")}[]`;
  return format === "date-time" ? "Zeitpunkt" : [type ?? "object"].flat().join(" | ");
};

/** Alle Felder einer Anfrage oder Antwort, auch die in Listen und Unterpunkten */
export function fieldsOf({ properties = {}, required = [] }: JsonSchema, prefix = ""): Field[] {
  return Object.entries(properties).flatMap(([name, schema]) => {
    const inner = schema.items?.properties ? schema.items : schema.properties ? schema : null;
    const field = { name: prefix + name, type: typeOf(schema), required: required.includes(name), text: schema.description };
    return [field, ...(inner ? fieldsOf(inner, `${prefix}${name}${schema.items ? "[]" : ""}.`) : [])];
  });
}

/** Aufruf für die Kommandozeile. Werkzeuge wie n8n lesen ihn auch ein. */
export function curl({ method, path, query, sample }: Operation, base: string, samples: Samples) {
  const values = sample?.(samples);
  const url = `${base}/api/v1${path.replace("{id}", "BUCHUNG")}${query && values ? `?${new URLSearchParams(values as Record<string, string>)}` : ""}`;
  return [
    `curl${method === "GET" ? "" : ` -X ${method}`} "${url}"`,
    `-H "Authorization: Bearer kb_DEIN_SCHLUESSEL"`,
    ...(values && !query ? [`-H "Content-Type: application/json"`, `-d '${JSON.stringify(values)}'`] : []),
  ].join(" \\\n  ");
}
