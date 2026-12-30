import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AREAS, KEPT_DAYS, at, changes, note, noteBooking, readActivity } from "./activity";
import type { Language } from "@prisma/client";
import { both, teamTexts } from "@/lib/texts/team";

const same = (text: string) => both(text, text);

const hasDb = !!process.env.DATABASE_URL;

describe("Was sich geändert hat", () => {
  const LABELS = { a: both("Dauer", "Duration"), b: both("Dauer", "Duration"), c: both("Fragen", "Questions"), d: both("Ort", "Location") };
  const before = { a: 30, b: [60], c: { x: 1, y: [1, 2] }, d: null };

  it("nennt jede Änderung einmal", () => {
    expect(changes(LABELS, before, { ...before, a: 45, b: [90], d: "Büro" })).toEqual(both("Dauer, Ort", "Duration, Location"));
    expect(changes(LABELS, before, { ...before })).toBeNull();
  });

  it("stört sich nicht an der Reihenfolge in gespeicherten Einstellungen und an Feldern, die bleiben sollen", () => {
    expect(changes(LABELS, before, { ...before, c: { y: [1, 2], x: 1 } })).toBeNull();
    expect(changes(LABELS, before, { ...before, c: { y: [2, 1], x: 1 } })).toEqual(both("Fragen", "Questions"));
    expect(changes(LABELS, before, { a: undefined, c: { x: 1, y: [1, 2], z: undefined } })).toBeNull();
  });
});

describe.skipIf(!hasDb)("Protokoll lesen und schreiben", async () => {
  const { db } = await import("@/lib/db");
  const { createFixture } = await import("@/test/fixtures");
  const { cleanUp } = await import("@/lib/loop");
  const { deleteAccount } = await import("@/lib/closing");
  let f: Awaited<ReturnType<typeof createFixture>>;
  const read = (timeZone = "UTC", language: Language = "DE") => readActivity({ organizationId: f.org.id }, 50, timeZone, teamTexts(language));

  beforeAll(async () => {
    f = await createFixture("eintraege", 3);
  });
  afterAll(() => f.remove());

  it("zeigt heutige Namen und Zeiten in der Zeitzone der Person, die liest", async () => {
    const [anna, ben] = f.hosts;
    await note(f.org.id, anna, { area: "termine", text: both(`hat den Termin am ${at(new Date("2027-01-04T09:00:00Z"))} von {0} an {1} übergeben`, `handed over the appointment on ${at(new Date("2027-01-04T09:00:00Z"))} from {0} to {1}`), people: [anna.id, ben.id] });
    await db.user.update({ where: { id: ben.id }, data: { name: "Ben Neu" } });
    expect((await read("Europe/Berlin"))[0]).toMatchObject({ who: "Gastgeber 1", text: "hat den Termin am 4. Januar 2027 um 10:00 Uhr von Gastgeber 1 an Ben Neu übergeben" });
    expect((await read("America/New_York"))[0].text).toContain("um 04:00 Uhr");
    expect((await read("Europe/Berlin", "EN"))[0].text).toMatch(/^handed over the appointment on 4 January 2027 at 10:00 from Gastgeber 1 to Ben Neu$/);
  });

  it("lässt sich von Namen in geschweiften Klammern nicht durcheinanderbringen", async () => {
    await note(f.org.id, f.hosts[0], { area: "typen", text: same("hat den Meeting-Typ „{0} {7} {2027-99-99T99:99:99.999Z} {x}“ angelegt") });
    expect((await read())[0].text).toBe("hat den Meeting-Typ „{0} {7} 2027-99-99T99:99:99.999Z {x}“ angelegt");
  });

  it("nennt, wer es war, auch ohne Konto", async () => {
    const booking = { id: "b1", groupId: null, organizationId: f.org.id };
    await noteBooking(booking, { userId: f.hosts[0].id, name: "egal" }, same("eins"));
    await noteBooking(booking, { name: "Firma" }, same("zwei"));
    await noteBooking({ ...booking, groupId: "g1" }, undefined, same("drei"));
    expect((await read()).slice(0, 3)).toMatchObject([
      { userId: null, who: "Jemand mit dem Link aus der E-Mail", bookingId: "g1" },
      { userId: null, who: "Ein anderes Programm", bookingId: "b1" },
      { userId: f.hosts[0].id, who: "Gastgeber 1", bookingId: "b1" },
    ]);
  });

  it("macht eine Änderung nicht rückgängig, nur weil der Eintrag scheitert", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(note("gibt-es-nicht", f.hosts[0], { area: "team", text: same("…") })).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });

  it("vergisst nach einem Jahr", async () => {
    const DAY = 86_400_000;
    const old = await db.activity.create({ data: { organizationId: f.org.id, area: "team", text: "alt", at: new Date(Date.now() - (KEPT_DAYS + 1) * DAY) } });
    const recent = await db.activity.create({ data: { organizationId: f.org.id, area: "team", text: "neu", at: new Date(Date.now() - (KEPT_DAYS - 1) * DAY) } });
    await cleanUp();
    expect(await db.activity.findMany({ where: { id: { in: [old.id, recent.id] } }, select: { text: true } })).toEqual([{ text: "neu" }]);
  });

  it("nennt eine gelöschte Person nicht mehr, auch nicht mit ihrer Adresse", async () => {
    const [anna, , clara] = f.hosts;
    await note(f.org.id, anna, { area: "team", text: same(`hat ${clara.email} als Mitglied eingeladen`) });
    await note(f.org.id, anna, { area: "team", text: same(`hat x${clara.email} als Mitglied eingeladen`) });
    await note(f.org.id, clara, { area: "team", text: same("ist dem Team beigetreten") });
    await deleteAccount(clara.id);
    expect((await read()).slice(0, 3).map((e) => `${e.who} ${e.text}`)).toEqual([
      "Ehemaliges Mitglied ist dem Team beigetreten",
      `Gastgeber 1 hat x${clara.email} als Mitglied eingeladen`,
      "Gastgeber 1 hat eine gelöschte Adresse als Mitglied eingeladen",
    ]);
  });

  it("kennt zu jedem Bereich einen Namen", () => {
    expect(Object.values(AREAS).every(Boolean)).toBe(true);
  });
});
