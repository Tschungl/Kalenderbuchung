import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { calendarAccount } from "@/test/fixtures";

const hasDb = !!process.env.DATABASE_URL;
vi.mock("@/lib/google", () => ({
  getGoogleBusy: async () => [],
  createGoogleEvent: async () => ({ eventId: "evt", meetUrl: null }),
  cancelGoogleEvent: async () => undefined,
}));
vi.mock("@/lib/mail", async (orig) => ({ ...(await orig<typeof import("@/lib/mail")>()), sendMail: async () => undefined }));

describe.skipIf(!hasDb)("Gleichzeitige Buchungen", async () => {
  const { db } = await import("@/lib/db");
  const { createBooking } = await import("./booking");
  const { loadEventTypeById } = await import("./slots");
  const suffix = `dbl-${Date.now().toString(36)}`;
  const start = new Date(Math.ceil(Date.now() / 86400_000) * 86400_000 + 10 * 86400_000 + 10 * 3600_000);
  let orgId = "";
  let userId = "";
  let etId = "";

  beforeAll(async () => {
    const all = [{ start: "00:00", end: "23:59" }];
    const weekly = { "1": all, "2": all, "3": all, "4": all, "5": all, "6": all, "7": all };
    userId = (await db.user.create({ data: { name: "G", email: `${suffix}@example.com`, schedule: { create: { timeZone: "UTC", weekly } }, accounts: { create: calendarAccount(suffix) } } })).id;
    orgId = (await db.organization.create({ data: { name: "D", slug: suffix } })).id;
    etId = (
      await db.eventType.create({ data: { organizationId: orgId, slug: "x", title: "X", minNoticeMin: 0, hosts: { create: { userId } } } })
    ).id;
  });
  afterAll(async () => {
    await db.organization.delete({ where: { id: orgId } });
    await db.user.delete({ where: { id: userId } });
  });

  it("vergibt dieselbe Zeit nur einmal", async () => {
    const et = (await loadEventTypeById(etId))!;
    const attempts = Array.from({ length: 8 }, (_, i) =>
      createBooking(et, { start, name: `Kunde ${i}`, email: `k${i}@example.com`, timeZone: "UTC", guests: [] }),
    );
    const results = await Promise.allSettled(attempts);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.booking.count({ where: { eventTypeId: etId, status: "CONFIRMED" } })).toBe(1);
  });
});
