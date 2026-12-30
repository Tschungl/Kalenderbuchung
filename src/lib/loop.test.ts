import { afterAll, beforeAll, expect, it, describe, vi } from "vitest";

const hasDb = !!process.env.DATABASE_URL;

// Alles, was sonst die Termine sämtlicher Firmen in der Testdatenbank anfassen würde
const work = vi.hoisted(() => ({
  checkCalendars: vi.fn(async () => {}),
  keepZoomConnected: vi.fn(async () => {}),
  warnAboutKeys: vi.fn(async () => {}),
  sendDueReminders: vi.fn(async () => 2),
  runDueJobs: vi.fn(async () => 3),
  none: async () => 0,
}));
vi.mock("@/lib/calendarCheck", () => ({ checkCalendars: work.checkCalendars, reportBrokenCalendars: work.none }));
vi.mock("@/lib/calendarSync", () => ({ askAboutDeclined: work.none, askAboutGone: work.none, syncCalendars: work.none }));
vi.mock("@/lib/integrations/keyExpiry", () => ({ warnAboutKeys: work.warnAboutKeys }));
vi.mock("@/lib/jobs", () => ({ runDueJobs: work.runDueJobs }));
vi.mock("@/lib/reminders", () => ({ sendDueReminders: work.sendDueReminders, sendFollowUps: work.none }));
vi.mock("@/lib/requests", () => ({ settleRequests: work.none }));
vi.mock("@/lib/zoom", () => ({ keepZoomConnected: work.keepZoomConnected }));

describe("Minutentakt", () => {
  it("verschickt Erinnerungen auch, wenn ein Kalender-Anbieter bei der Prüfung nicht antwortet", async () => {
    const { runBackgroundWork } = await import("./loop");
    let answer = () => {};
    work.checkCalendars.mockImplementationOnce(() => new Promise<void>((resolve) => (answer = resolve)));
    expect(await runBackgroundWork()).toMatchObject({ sent: 2, retried: 3 });
    expect(work.checkCalendars).toHaveBeenCalledOnce();
    expect(work.warnAboutKeys).toHaveBeenCalledOnce();
    expect(work.keepZoomConnected).not.toHaveBeenCalled();

    // Die nächste Minute wartet auch nicht und fragt nicht noch einmal
    expect(await runBackgroundWork()).toMatchObject({ sent: 2, retried: 3 });
    expect(work.checkCalendars).toHaveBeenCalledOnce();
    answer();
    await vi.waitFor(() => expect(work.keepZoomConnected).toHaveBeenCalledOnce());
  });
});

describe.skipIf(!hasDb)("Aufräumen", async () => {
  const { db } = await import("@/lib/db");
  const { cleanUp } = await import("./loop");
  const { createFixture } = await import("@/test/fixtures");
  let f: Awaited<ReturnType<typeof createFixture>>;
  beforeAll(async () => {
    f = await createFixture("aufraeumen");
  });
  afterAll(() => f.remove());

  it("löscht nur, was wirklich niemand mehr braucht", async () => {
    const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);
    const organizationId = f.org.id;
    const userId = f.hosts[0].id;
    await db.session.createMany({
      data: [
        { sessionToken: `alt-${userId}`, userId, expires: daysAgo(1) },
        { sessionToken: `neu-${userId}`, userId, expires: daysAgo(-1) },
      ],
    });
    await db.job.createMany({
      data: [
        { organizationId, kind: "mail", payload: {}, runAt: daysAgo(40), failedAt: daysAgo(31) },
        { organizationId, kind: "mail", payload: {}, runAt: daysAgo(40), failedAt: daysAgo(2) },
      ],
    });
    await db.invitation.createMany({
      data: [
        { organizationId, email: "abgelaufen@example.com", expiresAt: daysAgo(31) },
        { organizationId, email: "offen@example.com", expiresAt: daysAgo(-3) },
        { organizationId, email: "angenommen@example.com", expiresAt: daysAgo(31), acceptedAt: daysAgo(35) },
      ],
    });
    await cleanUp();
    // Nicht den Schlüssel vergleichen: ein parallel laufender Test verschlüsselt alle Sitzungen der Datenbank
    expect((await db.session.findMany({ where: { userId } })).map((s) => s.expires > new Date())).toEqual([true]);
    expect(await db.job.count({ where: { organizationId } })).toBe(1);
    const left = await db.invitation.findMany({ where: { organizationId }, orderBy: { email: "asc" } });
    expect(left.map((i) => i.email)).toEqual(["angenommen@example.com", "offen@example.com"]);
  });
});
