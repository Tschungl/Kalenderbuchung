import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { isOperator, operatorList, operatorOverview } from "./operator";

afterEach(() => vi.unstubAllEnvs());

describe("Wer den Server betreibt", () => {
  it("steht mit der ganzen Adresse auf der Liste, eine Domain reicht nicht", () => {
    expect(operatorList({ OPERATOR_EMAILS: "Kim@Firma.de, firma.de;@firma.de\n tom@firma.de," })).toEqual(["kim@firma.de", "tom@firma.de"]);
    for (const OPERATOR_EMAILS of ["", " , ", undefined]) expect(operatorList({ OPERATOR_EMAILS })).toEqual([]);
  });

  it("muss die Adresse bewiesen haben", () => {
    vi.stubEnv("OPERATOR_EMAILS", "kim@firma.de");
    const emailVerified = new Date();
    expect(isOperator({ email: "Kim@firma.de", emailVerified })).toBe(true);
    expect(isOperator({ email: "kim@firma.de", emailVerified: null })).toBe(false);
    for (const email of ["tom@firma.de", "firma.de", "", null]) expect(isOperator({ email, emailVerified }), String(email)).toBe(false);
    vi.stubEnv("OPERATOR_EMAILS", "");
    expect(isOperator({ email: "kim@firma.de", emailVerified })).toBe(false);
  });
});

describe.skipIf(!process.env.DATABASE_URL)("Übersicht für den Betreiber", async () => {
  const { db } = await import("@/lib/db");
  const { createFixture, inDays } = await import("@/test/fixtures");
  const f = await createFixture("betrieb", 2);
  afterAll(() => f.remove());

  it("zählt je Organisation und nennt keine Kunden", async () => {
    const type = await f.eventType();
    const old = new Date(Date.now() - 40 * 86_400_000);
    const book = (day: number, more: object = {}) =>
      db.booking.create({
        data: { organizationId: f.org.id, eventTypeId: type.id, hostId: f.hosts[0].id, startTime: inDays(day, "10:00"), endTime: inDays(day, "10:30"), attendees: { create: { name: "Geheimkunde", email: "geheim@example.com" } }, ...more },
      });
    const [newest] = [await book(3), await book(4, { status: "CANCELLED" }), await book(-35, { createdAt: old })];
    const overview = await operatorOverview();
    const listed = overview.organizations.find((org) => org.id === f.org.id);
    expect(listed).toMatchObject({ name: f.org.name, slug: f.org.slug, members: 2, recent: 2 });
    expect(listed!.last!.getTime()).toBeGreaterThanOrEqual(newest.createdAt.getTime());
    expect(overview.totals).toMatchObject({ organizations: expect.any(Number), people: expect.any(Number), recent: expect.any(Number), upcoming: expect.any(Number) });
    expect(overview.totals.recent).toBeGreaterThanOrEqual(2);
    expect(overview.totals.upcoming).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(overview)).not.toMatch(/geheim/i);
  });
});
