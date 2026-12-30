import { z } from "zod";
import { appUrl } from "@/lib/appUrl";
import {
  ApprovalShape, BookingShape, BookingsQuery, CancelQuery, CandidateShape, CreateBody, DeclineBody, EventTypeShape,
  HookBookingShape, MovedShape, NoShowBody, ReassignBody, ReassignedShape, RescheduleBody, SlotShape, SlotsQuery, inEnglish, said,
} from "./apiShapes";
import { both, type Both, type T } from "@/lib/texts/team";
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
  title: Both;
  text: Both;
  query?: z.ZodObject;
  body?: z.ZodObject;
  /** Zusätzliche Kopfzeilen, die ein Aufruf haben darf, mit Erklärung */
  headers?: Record<string, Both>;
  /** Beispiel für `query` oder `body` */
  sample?: (s: Samples, t: T) => Record<string, unknown>;
  created?: true;
  answer: z.ZodType;
  /** Liefert die Antwort in Teilen */
  paged?: true;
};

/** Überschriften zu den Gruppen in `OPERATIONS` */
export const TAGS: Record<string, Both> = {
  "Meeting-Typen und Zeiten": both("Meeting-Typen und Zeiten", "Meeting types and times"),
  Buchungen: both("Buchungen", "Bookings"),
  "Im Team übergeben": both("Im Team übergeben", "Handing over within the team"),
  Anfragen: both("Anfragen", "Requests"),
};

export const OPERATIONS: Record<string, Operation[]> = {
  "Meeting-Typen und Zeiten": [
    { id: "listEventTypes", method: "GET", path: "/event-types", title: both("Meeting-Typen", "Meeting types"), text: both("Alle Meeting-Typen mit Gastgebern und eigenen Fragen.", "All meeting types with hosts and your own questions."), answer: z.array(EventTypeShape) },
    {
      id: "listSlots", method: "GET", path: "/slots", title: both("Freie Zeiten", "Free times"), text: both("Was Kunden auf der Buchungsseite zur Auswahl sehen, höchstens sechs Wochen auf einmal.", "What customers can choose from on the booking page, at most six weeks at a time."),
      query: SlotsQuery, sample: ({ eventTypeId, day }) => ({ eventTypeId, from: `${day}T00:00:00Z`, to: `${day}T23:59:00Z` }), answer: z.array(SlotShape),
    },
  ],
  Buchungen: [
    {
      id: "listBookings", method: "GET", path: "/bookings", title: both("Buchungen lesen", "Read bookings"), text: both("Nach Beginn sortiert. Steht in der Antwort ein `nextCursor`, gibt es noch mehr.", "Sorted by start. If the response contains a `nextCursor`, there are more."),
      query: BookingsQuery, sample: ({ day }) => ({ from: day, status: "CONFIRMED" }), answer: z.array(BookingShape), paged: true,
    },
    {
      id: "createBooking", method: "POST", path: "/bookings", title: both("Termin buchen", "Book an appointment"), text: both("Bucht wie die Buchungsseite, mit allen Prüfungen und Mails. Verlangt der Meeting-Typ eine Bestätigung, ist das Ergebnis eine Anfrage.", "Books like the booking page, with all checks and emails. If the meeting type requires confirmation, the result is a request."),
      body: CreateBody, sample: ({ eventTypeId, day }) => ({ eventTypeId, start: `${day}T09:00:00Z`, name: "Kim Muster", email: "kim@example.com" }), created: true, answer: BookingShape,
      headers: { "Idempotency-Key": both("Damit darfst du es gefahrlos noch einmal versuchen, wenn keine Antwort kam: Steht der Termin schon, kommt er zurück, und es entsteht kein zweiter. Nimm für jede Buchung eine eigene Kennung, in n8n zum Beispiel `{{ $execution.id }}`.", "Lets you safely try again if there was no response: if the appointment already exists, it is returned and no second one is created. Use a separate ID for each booking, in n8n for example `{{ $execution.id }}`.") },
    },
    { id: "getBooking", method: "GET", path: "/bookings/{id}", title: both("Eine Buchung lesen", "Read one booking"), text: both("Mit dem aktuellen Stand.", "With its current status."), answer: BookingShape },
    {
      id: "rescheduleBooking", method: "POST", path: "/bookings/{id}/reschedule", title: both("Verschieben", "Reschedule"), text: both("Liefert eine neue Buchung, die alte ist danach abgesagt. Bei einem Gruppentermin zieht nur dieser eine Kunde um.", "Returns a new booking, and the old one is then cancelled. For a group appointment, only this one customer is moved."),
      body: RescheduleBody, sample: ({ day }) => ({ start: `${day}T10:00:00Z` }), created: true, answer: BookingShape,
    },
    {
      id: "cancelBooking", method: "DELETE", path: "/bookings/{id}", title: both("Absagen", "Cancel"), text: both("Der Eintrag im Kalender verschwindet, und alle Beteiligten bekommen eine Mail. Bei einem Gruppentermin fällt nur dieser eine Kunde weg.", "The calendar entry disappears, and everyone involved receives an email. For a group appointment, only this one customer is removed."),
      query: CancelQuery, sample: (_, t) => ({ reason: t("Krankheit", "Illness") }), answer: BookingShape,
    },
    {
      id: "markNoShow", method: "POST", path: "/bookings/{id}/no-show", title: both("Nicht erschienen", "No-show"), text: both("Vermerkt, dass der Kunde nicht gekommen ist. Das geht, sobald der Termin begonnen hat.", "Records that the customer did not come. This is possible once the appointment has started."),
      body: NoShowBody, sample: () => ({ noShow: true }), answer: BookingShape,
    },
  ],
  "Im Team übergeben": [
    { id: "listCandidates", method: "GET", path: "/bookings/{id}/candidates", title: both("Wer kann übernehmen?", "Who can take over?"), text: both("Alle aus dem Team, zuerst wer Zeit hat. Gefragt werden dafür die Kalender.", "Everyone in the team, those who are free first. The calendars are checked for this."), answer: z.array(CandidateShape) },
    {
      id: "reassignBooking", method: "POST", path: "/bookings/{id}/reassign", title: both("Übergeben", "Hand over"), text: both("Zeit und Buchungsnummer bleiben, alle Beteiligten bekommen eine Mail. Ein Gruppentermin wechselt als Ganzes.", "The time and booking number stay the same, and everyone involved receives an email. A group appointment moves as a whole."),
      body: ReassignBody, sample: ({ hostId }, t) => ({ hostId, note: t("Danke, dass du einspringst!", "Thank you for stepping in!") }), answer: BookingShape,
    },
  ],
  Anfragen: [
    { id: "confirmBooking", method: "POST", path: "/bookings/{id}/confirm", title: both("Bestätigen", "Confirm"), text: both("Aus der Anfrage wird ein fester Termin.", "The request becomes a fixed appointment."), answer: BookingShape },
    { id: "declineBooking", method: "POST", path: "/bookings/{id}/decline", title: both("Ablehnen", "Decline"), text: both("Der Kunde bekommt eine Mail.", "The customer receives an email."), body: DeclineBody, sample: (_, t) => ({ reason: t("An dem Tag sind wir auf einer Messe.", "We are at a trade fair that day.") }), answer: BookingShape },
  ],
};

export const HOOKS: Record<WebhookEvent, { shape: z.ZodObject; text: Both }> = {
  "booking.requested": { shape: HookBookingShape, text: both("Ein Kunde möchte einen Termin, der erst bestätigt werden muss.", "A customer would like an appointment that first has to be confirmed.") },
  "booking.created": { shape: HookBookingShape, text: both("Ein Termin steht fest. Nach einer Anfrage kommt das Ereignis mit der Zusage.", "An appointment is fixed. After a request, the event is sent once it is accepted.") },
  "booking.declined": { shape: BookingShape, text: both("Aus einer Anfrage wird nichts.", "A request comes to nothing.") },
  "booking.cancelled": { shape: BookingShape, text: both("Ein Termin fällt aus.", "An appointment is cancelled.") },
  "booking.rescheduled": { shape: MovedShape, text: both("Ein Termin hat eine neue Zeit. Dazu kommen `booking.created` für die neue und `booking.cancelled` für die alte Buchung. Verschiebt ihn jemand direkt im Kalender, bleibt es dieselbe Buchung, und es kommt nur dieses Ereignis.", "An appointment has a new time. In addition, `booking.created` is sent for the new booking and `booking.cancelled` for the old one. If someone moves it directly in the calendar, it remains the same booking and only this event is sent.") },
  "booking.reassigned": { shape: ReassignedShape, text: both("Jemand anderes aus dem Team hat den Termin übernommen.", "Someone else in the team has taken over the appointment.") },
  "booking.no_show": { shape: HookBookingShape, text: both("Der Kunde ist nicht erschienen, oder der Vermerk wurde zurückgenommen.", "The customer did not show up, or the mark was removed.") },
  "negotiation.approval_requested": { shape: ApprovalShape, text: both("Der KI-Assistent braucht eine Freigabe für eine Zeit außerhalb der Regeln.", "The AI assistant needs approval for a time outside the rules.") },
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
export function jsonSchema(shape: z.ZodType, t: T, { link = false } = {}): JsonSchema {
  const { $schema: _, ...schema } = z.toJSONSchema(shape, {
    io: "input",
    override: ({ zodSchema, jsonSchema, path }) => {
      if (jsonSchema.description && t.language === "EN") jsonSchema.description = inEnglish(jsonSchema.description);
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
  400: both("Etwas stimmt an den Angaben nicht, `error` sagt was.", "Something is wrong with the input, `error` says what."),
  401: both("Der Schlüssel fehlt, gilt nicht oder ist abgelaufen.", "The key is missing, invalid or expired."),
  403: both("Der Schlüssel darf nur lesen.", "The key is read only."),
  404: both("Das gibt es nicht, oder es gehört einer anderen Organisation.", "This does not exist, or it belongs to another organisation."),
  409: both("Das geht gerade nicht, zum Beispiel weil die Zeit inzwischen vergeben ist.", "This is not possible at the moment, for example because the time has been taken in the meantime."),
  429: both("Zu viele Aufrufe. `Retry-After` nennt die Sekunden bis zum nächsten Versuch.", "Too many calls. `Retry-After` gives the seconds until the next attempt."),
  502: both("Der Kalender des Gastgebers antwortet nicht. Später noch einmal versuchen.", "The host’s calendar is not responding. Try again later."),
};

function describe(op: Operation, tag: string, t: T) {
  const answer = z.object({ data: op.answer, ...(op.paged && { nextCursor: z.string().nullable().describe(said("Für den nächsten Aufruf, `null` = das war alles", "For the next call, `null` = that was everything")) }) });
  const query = op.query && jsonSchema(op.query, t);
  return {
    operationId: op.id,
    tags: [t(TAGS[tag])],
    summary: t(op.title),
    description: t(op.text),
    parameters: [
      ...(op.path.includes("{id}") ? [{ name: "id", in: "path", required: true, description: t("Kennung der Buchung", "ID of the booking"), schema: { type: "string" } }] : []),
      ...Object.entries(query?.properties ?? {}).map(([name, { description, ...schema }]) => ({ name, in: "query", required: !!query!.required?.includes(name), description, schema })),
      ...Object.entries(op.headers ?? {}).map(([name, description]) => ({ name, in: "header", required: false, description: t(description), schema: { type: "string", maxLength: 255 } })),
    ],
    ...(op.body && { requestBody: { required: !!jsonSchema(op.body, t).required?.length, ...json(jsonSchema(op.body, t)) } }),
    responses: {
      [op.created ? 201 : 200]: { description: t("Hat geklappt", "Successful"), ...json(jsonSchema(answer, t, { link: true })) },
      // Lesen darf jeder Schlüssel
      ...Object.fromEntries(Object.keys(PROBLEMS).filter((status) => op.method !== "GET" || status !== "403").map((status) => [status, { $ref: `#/components/responses/${status}` }])),
    },
  };
}

/** OpenAPI 3.1, https://spec.openapis.org/oas/v3.1.1.html */
export function openApi(t: T) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const [tag, operations] of Object.entries(OPERATIONS)) {
    for (const op of operations) (paths[op.path] ??= {})[op.method.toLowerCase()] = describe(op, tag, t);
  }
  const hook = (event: string, { shape, text }: (typeof HOOKS)[WebhookEvent]) => ({
    post: {
      operationId: event.replace(/[._](\w)/g, (_, letter: string) => letter.toUpperCase()),
      summary: t(WEBHOOK_EVENT_LABEL[event as WebhookEvent]),
      description: t(text),
      requestBody: json(jsonSchema(z.object({ event: z.literal(event), createdAt: z.string().meta({ format: "date-time" }), data: shape }), t, { link: true })),
      responses: { "2XX": { description: t("Angekommen. Bei jeder anderen Antwort folgen weitere Versuche.", "Received. Any other response is followed by further attempts.") } },
    },
  });
  return {
    openapi: "3.1.1",
    info: { title: "Kalenderbuchung", version: "1.0.0", description: t("Termine lesen, buchen und ändern. Der Schlüssel kommt aus dem Dashboard unter „Integrationen“.", "Read, book and change appointments. You get the key in the dashboard under “Integrations”.") },
    servers: [{ url: `${appUrl()}/api/v1` }],
    security: [{ key: [] }],
    tags: Object.keys(OPERATIONS).map((tag) => ({ name: t(TAGS[tag]) })),
    paths,
    webhooks: Object.fromEntries(Object.entries(HOOKS).map(([event, details]) => [event, hook(event, details)])),
    components: {
      securitySchemes: { key: { type: "http", scheme: "bearer", description: t("API-Schlüssel, beginnt mit kb_", "API key, starts with kb_") } },
      schemas: {
        ...Object.fromEntries([...NAMES].map(([shape, name]) => [name, jsonSchema(shape as z.ZodType, t)])),
        Error: { type: "object", required: ["error"], properties: { error: { type: "string" }, issues: { type: "array", items: { type: "object" } } } },
      },
      responses: Object.fromEntries(Object.entries(PROBLEMS).map(([status, description]) => [status, { description: t(description), ...json({ $ref: "#/components/schemas/Error" }) }])),
    },
  };
}

export type Field = { name: string; type: string; required: boolean; text?: string };

const typeOf = ({ type, format, enum: values, items, anyOf }: JsonSchema, t: T): string => {
  if (values) return values.map((v) => JSON.stringify(v)).join(" | ");
  if (anyOf) return [...new Set(anyOf.map((one) => typeOf(one, t)))].join(" | ");
  if (type === "array") return `${typeOf(items ?? {}, t).replace(/^(.* \| .*)$/, "($1)")}[]`;
  return format === "date-time" ? t("Zeitpunkt", "date and time") : [type ?? "object"].flat().join(" | ");
};

/** Alle Felder einer Anfrage oder Antwort, auch die in Listen und Unterpunkten */
export function fieldsOf({ properties = {}, required = [] }: JsonSchema, t: T, prefix = ""): Field[] {
  return Object.entries(properties).flatMap(([name, schema]) => {
    const inner = schema.items?.properties ? schema.items : schema.properties ? schema : null;
    const field = { name: prefix + name, type: typeOf(schema, t), required: required.includes(name), text: schema.description };
    return [field, ...(inner ? fieldsOf(inner, t, `${prefix}${name}${schema.items ? "[]" : ""}.`) : [])];
  });
}

/** Aufruf für die Kommandozeile. Werkzeuge wie n8n lesen ihn auch ein. */
export function curl({ method, path, query, sample }: Operation, base: string, samples: Samples, t: T) {
  const values = sample?.(samples, t);
  const url = `${base}/api/v1${path.replace("{id}", t("BUCHUNG", "BOOKING"))}${query && values ? `?${new URLSearchParams(values as Record<string, string>)}` : ""}`;
  return [
    `curl${method === "GET" ? "" : ` -X ${method}`} "${url}"`,
    `-H "Authorization: Bearer ${t("kb_DEIN_SCHLUESSEL", "kb_YOUR_KEY")}"`,
    ...(values && !query ? [`-H "Content-Type: application/json"`, `-d '${JSON.stringify(values)}'`] : []),
  ].join(" \\\n  ");
}
