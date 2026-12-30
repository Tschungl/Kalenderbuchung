import { existsSync, readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { OPERATIONS, curl, fieldsOf, jsonSchema, openApi, type Operation } from "./apiDocs";
import { BookingShape, BookingsQuery, CreateBody, EventTypeShape } from "./apiShapes";
import { WEBHOOK_EVENTS } from "./webhooks";
import { teamTexts } from "@/lib/texts/team";

const t = teamTexts("DE");

const ROOT = "src/app/api/v1";
const operations = Object.values(OPERATIONS).flat();
const samples = { eventTypeId: "et1", hostId: "u1", day: "2027-01-13" };

describe("Beschreibung der REST-API", () => {
  it("kennt jede Route und erfindet keine", () => {
    const routes = readdirSync(ROOT, { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith("route.ts") && !file.startsWith("openapi.json"))
      .flatMap((file) => [...readFileSync(`${ROOT}/${file}`, "utf8").matchAll(/^export const (GET|POST|PUT|PATCH|DELETE)\b/gm)].map(([, method]) => `${method} /${file.replace(/\/route\.ts$/, "").replace("[id]", "{id}")}`));
    expect(routes.length).toBeGreaterThan(10);
    expect(operations.map((op) => `${op.method} ${op.path}`).sort()).toEqual(routes.sort());
    expect(new Set(operations.map((op) => op.id)).size).toBe(operations.length);
    expect(existsSync(`${ROOT}/openapi.json/route.ts`)).toBe(true);
  });

  it("verweist nur auf Teile, die es gibt", () => {
    const doc = JSON.parse(JSON.stringify(openApi(t)));
    const refs = [...JSON.stringify(doc).matchAll(/"\$ref":"([^"]+)"/g)].map(([, ref]) => ref);
    expect(new Set(refs)).toContain("#/components/schemas/Booking");
    for (const ref of new Set(refs)) {
      const target = ref.replace("#/", "").split("/").reduce((node, key) => node?.[key], doc);
      expect(target, ref).toBeTruthy();
      expect(target.$ref, ref).toBeUndefined();
    }
    expect(Object.keys(doc.webhooks).sort()).toEqual([...WEBHOOK_EVENTS].sort());
    expect(doc.paths["/bookings/{id}"].delete.parameters.map((p: { name: string }) => p.name)).toEqual(["id", "reason"]);
    expect(doc.paths["/bookings"].post.parameters).toMatchObject([{ name: "Idempotency-Key", in: "header", required: false }]);
    expect(doc.paths["/bookings/{id}/decline"].post.requestBody.required).toBe(false);
    expect(doc.paths["/bookings"].post.requestBody.required).toBe(true);
    // Neue Felder in Antworten sollen erzeugte Programme nicht stören
    expect(JSON.stringify(doc)).not.toContain("additionalProperties\":false");
  });

  it("zeigt nur Beispiele, die auch angenommen werden", () => {
    for (const op of operations) {
      const shape = op.query ?? op.body;
      expect(!!op.sample, op.id).toBe(!!shape);
      if (shape && op.sample) expect(shape.safeParse(op.sample(samples, t)).error, op.id).toBeUndefined();
    }
  });

  it("schreibt fertige Aufrufe", () => {
    const find = (id: string) => operations.find((op) => op.id === id) as Operation;
    expect(curl(find("getBooking"), "https://t.de", samples, t)).toBe('curl "https://t.de/api/v1/bookings/BUCHUNG" \\\n  -H "Authorization: Bearer kb_DEIN_SCHLUESSEL"');
    expect(curl(find("listBookings"), "https://t.de", samples, t)).toContain('curl "https://t.de/api/v1/bookings?from=2027-01-13&status=CONFIRMED"');
    expect(curl(find("cancelBooking"), "https://t.de", samples, t)).toContain('curl -X DELETE "https://t.de/api/v1/bookings/BUCHUNG?reason=Krankheit"');
    expect(curl(find("reassignBooking"), "https://t.de", samples, t)).toContain(`-d '{"hostId":"u1","note":"Danke, dass du einspringst!"}'`);
    // Ein einfaches Anführungszeichen würde den Aufruf in der Kommandozeile abschneiden
    for (const op of operations) expect(curl(op, "https://t.de", samples, t).split("'").length % 2, op.id).toBe(1);
  });

  it("listet Felder mit Art, Pflicht und Unterpunkten", () => {
    const booking = fieldsOf(jsonSchema(BookingShape, t), t);
    expect(booking.find((f) => f.name === "attendees[].email")).toMatchObject({ type: "string | null", required: true });
    expect(booking.find((f) => f.name === "start")).toMatchObject({ type: "Zeitpunkt" });
    const create = fieldsOf(jsonSchema(CreateBody, t), t);
    expect(create.filter((f) => f.required).map((f) => f.name)).toEqual(["eventTypeId", "start", "name", "email"]);
    expect(fieldsOf(jsonSchema(BookingsQuery, t), t).find((f) => f.name === "status")?.type).toBe('"PENDING" | "CONFIRMED" | "CANCELLED" | "DECLINED"');
    // Zu jedem Feld einer Anfrage steht, was hineingehört
    for (const op of operations) {
      const shape = op.query ?? op.body;
      for (const field of shape ? fieldsOf(jsonSchema(shape, t), t) : []) expect(field.text, `${op.id} ${field.name}`).toBeTruthy();
    }
    expect(fieldsOf(jsonSchema(EventTypeShape, t), t).find((f) => f.name === "questions[].options")?.type).toBe("string[]");
  });
});
