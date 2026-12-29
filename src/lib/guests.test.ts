import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { normalizeGuests } from "./booking";
import { calendarAccount } from "@/test/fixtures";
import { CustomerError } from "./texts/errors";

const hasDb = !!process.env.DATABASE_URL;
const google = vi.hoisted(() => ({
  getGoogleBusy: vi.fn(async () => []),
  createGoogleEvent: vi.fn(async (..._args: unknown[]) => ({ eventId: `evt_${Math.random()}`, meetUrl: "https://meet.example/x" })),
  cancelGoogleEvent: vi.fn(async () => undefined),
}));
const mail = vi.hoisted(() => ({ sendMail: vi.fn(async (_to: string, _subject: string, _text: string) => undefined) }));
vi.mock("@/lib/google", () => google);
vi.mock("@/lib/mail", async (orig) => ({ ...(await orig<typeof import("@/lib/mail")>()), sendMail: mail.sendMail }));

describe("normalizeGuests", () => {
  it("entfernt Dubletten, Leereinträge und den Buchenden selbst", () => {
    expect(
      normalizeGuests(["Ben@Firma.de", { email: "ben@firma.de", name: "Ben" }, { email: " cara@firma.de ", name: " Cara " }, "kunde@firma.de", ""], "Kunde@firma.de"),
    ).toEqual([{ email: "ben@firma.de", name: undefined }, { email: "cara@firma.de", name: "Cara" }]);
  });
});

describe.skipIf(!hasDb)("Kollegen mit einladen", async () => {
  const { db } = await import("@/lib/db");
  const { createBooking } = await import("./booking");
  const { loadEventTypeById } = await import("./slots");
  const suffix = Date.now().toString(36);
  let orgId = "";
  let userId = "";
  let etId = "";
  const day = new Date(Date.now() + 15 * 86400_000);
  while ([0, 6].includes(day.getUTCDay())) day.setUTCDate(day.getUTCDate() + 1);
  const mailTo = (address: string) => mail.sendMail.mock.calls.find(([to]) => to === address)!;
  const at = (h: number) => new Date(`${day.toISOString().slice(0, 10)}T${String(h).padStart(2, "0")}:00:00Z`);

  beforeAll(async () => {
    const all = { start: "06:00", end: "20:00" };
    const user = await db.user.create({
      data: {
        name: "Gastgeberin",
        email: `gst-${suffix}@example.com`,
        schedule: { create: { timeZone: "UTC", weekly: { "1": [all], "2": [all], "3": [all], "4": [all], "5": [all] } } },
        accounts: { create: calendarAccount(suffix) },
      },
    });
    userId = user.id;
    const org = await db.organization.create({ data: { name: "Gäste", slug: `gst-${suffix}` } });
    orgId = org.id;
    const et = await db.eventType.create({
      data: { organizationId: org.id, slug: "x", title: "Beratung", minNoticeMin: 0, maxGuests: 2, hosts: { create: { userId } } },
    });
    etId = et.id;
  });

  afterAll(async () => {
    await db.organization.delete({ where: { id: orgId } });
    await db.user.delete({ where: { id: userId } });
  });

  it("lädt Kollegen in den Kalender ein und schickt ihnen eine Mail", async () => {
    const et = (await loadEventTypeById(etId))!;
    mail.sendMail.mockClear();
    const booking = await createBooking(et, {
      start: at(10),
      name: "Kundin",
      email: "kundin@firma.de",
      timeZone: "UTC",
      guests: [{ email: "ben@firma.de", name: "Ben Kollege" }, "cara@firma.de"],
    });
    const input = google.createGoogleEvent.mock.calls.at(-1)![2] as { attendees: { email: string; displayName?: string }[] };
    expect(input.attendees).toEqual(
      expect.arrayContaining([
        { email: "kundin@firma.de", displayName: "Kundin" },
        { email: "ben@firma.de", displayName: "Ben Kollege" },
        { email: "cara@firma.de", displayName: undefined },
      ]),
    );
    expect(mail.sendMail.mock.calls.map(([to]) => to).sort()).toEqual(["ben@firma.de", "cara@firma.de", `gst-${suffix}@example.com`, "kundin@firma.de"]);
    const benMail = mailTo("ben@firma.de");
    expect(benMail[1]).toContain("Einladung: Beratung");
    // Standard-Anrede der Organisation ist "Sie"
    expect(benMail[2]).toContain("Guten Tag Ben Kollege");
    expect(benMail[2]).toContain("Kundin hat Sie");
    expect(mailTo("kundin@firma.de")[2]).toContain("Ihr Termin „Beratung“");
    const attendees = await db.attendee.findMany({ where: { bookingId: booking.id, isGuest: true }, orderBy: { email: "asc" } });
    expect(attendees.map((a) => a.name)).toEqual(["Ben Kollege", "cara@firma.de"]);
  });

  it("duzt, wenn die Organisation Du eingestellt hat", async () => {
    await db.organization.update({ where: { id: orgId }, data: { salutation: "DU" } });
    const et = (await loadEventTypeById(etId))!;
    mail.sendMail.mockClear();
    await createBooking(et, { start: at(12), name: "Kim", email: "kim@firma.de", timeZone: "UTC", guests: ["lea@firma.de"] });
    expect(mailTo("kim@firma.de")[2]).toContain("Hallo Kim,");
    expect(mailTo("kim@firma.de")[2]).toContain("dein Termin „Beratung“");
    expect(mailTo("lea@firma.de")[2]).toContain("Kim hat dich");
    await db.organization.update({ where: { id: orgId }, data: { salutation: "SIE" } });
  });

  it("hält das Limit pro Meeting-Typ ein", async () => {
    const et = (await loadEventTypeById(etId))!;
    await expect(
      createBooking(et, { start: at(14), name: "K", email: "k@firma.de", timeZone: "UTC", guests: ["a@x.de", "b@x.de", "c@x.de"] }),
    ).rejects.toBeInstanceOf(CustomerError);
  });
});
