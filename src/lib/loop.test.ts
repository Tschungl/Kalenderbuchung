import { afterAll, beforeAll, expect, it, describe } from "vitest";

const hasDb = !!process.env.DATABASE_URL;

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
