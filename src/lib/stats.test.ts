import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { axisTicks } from "./chartScale";
import { db } from "./db";
import { loadStats, periodUntil } from "./stats";
import { createFixture, type Fixture } from "@/test/fixtures";
import { teamTexts } from "@/lib/texts/team";

const t = teamTexts("DE");

describe("Zeiträume der Statistik", () => {
  it("30 Tage enden heute, der Vergleich deckt die 30 Tage davor ab", () => {
    const p = periodUntil("2030-03-10", "30", t);
    expect(p.sections).toHaveLength(30);
    expect(p.sections[0]).toMatchObject({ from: "2030-02-09", to: "2030-02-10", label: "9.2.", title: "Samstag, 9. Februar" });
    expect(p.sections[29]).toMatchObject({ from: "2030-03-10", to: "2030-03-11" });
    expect(p.previous).toEqual({ from: "2030-01-10", to: "2030-02-09" });
  });

  it("12 Wochen bestehen aus lückenlosen Blöcken von sieben Tagen", () => {
    const { sections, previous } = periodUntil("2030-03-10", "84", t);
    expect(sections).toHaveLength(12);
    expect(sections[11]).toMatchObject({ from: "2030-03-04", to: "2030-03-11", title: "4.3. bis 10.3." });
    for (let i = 1; i < 12; i++) expect(sections[i].from).toBe(sections[i - 1].to);
    expect(previous.to).toBe(sections[0].from);
  });

  it("12 Monate vergleichen mit dem Vorjahr bis zum gleichen Tag", () => {
    const { sections, from, previous } = periodUntil("2030-03-10", "365", t);
    expect(sections.map((s) => s.label)).toEqual(["Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez", "Jan", "Feb", "Mär"]);
    expect(from).toBe("2029-04-01");
    expect(previous).toEqual({ from: "2028-04-01", to: "2029-03-11" });
  });
});

describe("Achsenwerte", () => {
  it("sind glatt, ganzzahlig und reichen über den größten Wert", () => {
    expect(axisTicks(0)).toEqual([0, 1]);
    expect(axisTicks(3)).toEqual([0, 1, 2, 3]);
    expect(axisTicks(7)).toEqual([0, 2, 4, 6, 8]);
    expect(axisTicks(41)).toEqual([0, 20, 40, 60]);
    expect(axisTicks(970)).toEqual([0, 250, 500, 750, 1000]);
    for (const max of [1, 9, 10, 11, 99, 101, 2750, 33453]) {
      const ticks = axisTicks(max);
      expect(ticks.at(-1)).toBeGreaterThanOrEqual(max);
      expect(ticks.length).toBeLessThanOrEqual(6);
      expect(ticks.every(Number.isInteger)).toBe(true);
    }
  });
});

describe("Zählung in der Datenbank", () => {
  let f: Fixture;
  let other: Fixture;
  // Sonntag, 10. März 2030, 12 Uhr in Berlin
  const now = Date.parse("2030-03-10T11:00:00Z");

  beforeAll(async () => {
    f = await createFixture("statistik", 2);
    other = await createFixture("statistik-fremd");
    const [a, b] = [await f.eventType(), await f.eventType()];
    const foreign = await other.eventType();
    const book = (createdAt: string, startTime: string, data: { eventTypeId?: string; hostId?: string; status?: "CANCELLED"; rescheduledFromId?: string; noShowAt?: Date } = {}) =>
      db.booking.create({
        data: { organizationId: f.org.id, eventTypeId: a.id, hostId: f.hosts[0].id, createdAt, startTime, endTime: new Date(Date.parse(startTime) + 1_800_000), ...data },
      });
    await book("2030-03-09T23:30:00Z", "2030-03-11T08:00:00Z"); // in Berlin schon der 10. März, Termin Montag 9 Uhr
    await book("2030-03-05T10:00:00Z", "2030-04-01T07:00:00Z", { eventTypeId: b.id }); // Sommerzeit: Montag 9 Uhr
    await book("2030-03-05T10:00:00Z", "2030-03-12T13:00:00Z", { status: "CANCELLED" });
    const moved = await book("2030-03-06T10:00:00Z", "2030-03-13T09:00:00Z", { status: "CANCELLED" });
    await book("2030-03-07T10:00:00Z", "2030-03-14T09:00:00Z", { rescheduledFromId: moved.id, hostId: f.hosts[1].id });
    await book("2030-02-08T22:59:00Z", "2030-02-12T09:00:00Z"); // eine Minute vor Beginn des Zeitraums
    await book("2030-02-20T10:00:00Z", "2030-03-01T09:00:00Z", { hostId: f.hosts[1].id, noShowAt: new Date("2030-03-01T09:20:00Z") });
    await book("2030-02-20T10:00:00Z", "2030-03-08T09:00:00Z", { hostId: f.hosts[1].id });
    await db.booking.create({
      data: { organizationId: other.org.id, eventTypeId: foreign.id, hostId: other.hosts[0].id, createdAt: new Date(now - 86_400_000), startTime: new Date(now), endTime: new Date(now) },
    });
    for (const status of ["BOOKED", "OPEN", "AWAITING_APPROVAL", "BOOKED"] as const) {
      await db.negotiation.create({
        data: { organizationId: f.org.id, eventTypeId: a.id, customerName: "K", customerEmail: "k@example.com", timeZone: "UTC", status, createdAt: new Date(now - 86_400_000) },
      });
    }
  });
  afterAll(async () => {
    await f.remove();
    await other.remove();
  });

  it("zählt Verschiebungen nicht als Absage, rechnet in Ortszeit und vergleicht mit dem Zeitraum davor", async () => {
    const s = await loadStats(f.org.id, "30", "Europe/Berlin", t, now);
    expect(s).toMatchObject({ booked: 6, bookedBefore: 1, cancelled: 1, cancelRate: 1 / 6, rescheduled: 1 });
    // Künftige Termine zählen für den Anteil nicht mit
    expect(s).toMatchObject({ missed: 1, missedRate: 0.5 });
    expect(s.negotiations).toEqual({ total: 4, booked: 2, waiting: 1 });
    expect(s.timeline.at(-1)).toMatchObject({ title: "Sonntag, 10. März", count: 1 });
    expect(s.timeline.reduce((n, x) => n + x.count, 0)).toBe(6);
    expect(s.byEventType.map(([, n]) => n)).toEqual([4, 1]);
    expect(s.byHost).toEqual([[f.hosts[1].id, 3], [f.hosts[0].id, 2]]);
    expect(s.busyTimes.hours).toEqual([9, 10]);
    expect(s.busyTimes.rows[0]).toEqual([2, 0]); // Montag 9 Uhr, einmal in Winter- und einmal in Sommerzeit
    expect(s.busyTimes.rows[3]).toEqual([0, 1]); // Donnerstag 10 Uhr
    expect(s.busyTimes.rows[4]).toEqual([0, 2]);
  });

  it("kommt mit einer leeren Organisation zurecht", async () => {
    const empty = await createFixture("statistik-leer");
    const s = await loadStats(empty.org.id, "365", "America/New_York", t, now);
    expect(s).toMatchObject({ booked: 0, bookedBefore: 0, cancelRate: 0, missed: 0, missedRate: 0, byHost: [], busyTimes: { hours: [], rows: [] } });
    await empty.remove();
  });
});
