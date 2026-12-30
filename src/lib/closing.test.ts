import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hasDb = !!process.env.DATABASE_URL;

vi.mock("@/lib/google", async (original) => ({ ...(await original<typeof import("./google")>()), revokeGoogleAccess: vi.fn(async () => {}) }));

describe.skipIf(!hasDb)("Organisation und Zugang löschen", async () => {
  const { db } = await import("@/lib/db");
  const { revokeGoogleAccess } = await import("@/lib/google");
  const { countUpcoming, deleteAccount, deleteOrganization, soleMemberships, upcomingByPerson } = await import("./closing");
  const { createFixture, inDays } = await import("@/test/fixtures");

  let f: Awaited<ReturnType<typeof createFixture>>;
  beforeEach(async () => {
    f = await createFixture("schliessen", 2);
  });
  afterEach(async () => {
    await db.job.deleteMany({ where: { organizationId: f.org.id } });
    await db.booking.deleteMany({ where: { organizationId: f.org.id } });
    await db.organization.deleteMany({ where: { id: f.org.id } });
    await db.user.deleteMany({ where: { id: { in: f.hosts.map((h) => h.id) } } });
  });
  afterAll(() => vi.restoreAllMocks());

  const book = async (day: number, host = f.hosts[0], coHostIds: string[] = []) => {
    const type = await f.eventType();
    return db.booking.create({
      data: {
        organizationId: f.org.id, eventTypeId: type.id, hostId: host.id, coHostIds,
        startTime: inDays(day, "10:00"), endTime: inDays(day, "10:30"),
        attendees: { create: { name: "Erika", email: "erika@example.com" } },
      },
    });
  };
  const user = (i: number) => db.user.findUnique({ where: { id: f.hosts[i].id }, include: { accounts: true, sessions: true, schedule: true, memberships: true } });

  it("Organisation verschwindet mit allem, die Zugänge bleiben", async () => {
    const booking = await book(3);
    await db.job.create({ data: { organizationId: f.org.id, kind: "mail", payload: {}, runAt: new Date() } });
    expect(await countUpcoming(f.org.id)).toBe(1);
    await deleteOrganization(f.org.id);
    expect(await db.organization.count({ where: { id: f.org.id } })).toBe(0);
    expect(await db.booking.count({ where: { id: booking.id } })).toBe(0);
    expect(await db.attendee.count({ where: { bookingId: booking.id } })).toBe(0);
    expect(await db.job.count({ where: { organizationId: f.org.id } })).toBe(0);
    expect((await user(0))?.memberships).toEqual([]);
  });

  it("Zugang mit vergangenen Terminen wird unkenntlich, ohne Termine ganz gelöscht", async () => {
    const [, member] = f.hosts;
    const past = await book(-3, member);
    const type = await f.eventType({ mode: "ROUND_ROBIN" });
    await db.session.create({ data: { userId: member.id, sessionToken: `s-${member.id}`, expires: inDays(3, "00:00") } });
    await deleteAccount(member.id);
    expect(vi.mocked(revokeGoogleAccess).mock.calls.map(([account]) => account.userId)).toEqual([member.id]);
    expect(await user(1)).toMatchObject({ name: "Ehemaliges Mitglied", email: null, accounts: [], sessions: [], schedule: null, memberships: [] });
    expect(await db.booking.count({ where: { id: past.id, hostId: member.id } })).toBe(1);
    expect((await db.eventTypeHost.findMany({ where: { eventTypeId: type.id } })).map((h) => h.userId)).toEqual([f.hosts[0].id]);

    // Jetzt ist der Inhaber allein: Mit ihm verschwindet die Organisation
    expect((await soleMemberships(f.hosts[0].id)).alone.map((o) => o.id)).toEqual([f.org.id]);
    await deleteAccount(f.hosts[0].id);
    expect(await user(0)).toBeNull();
    expect(await db.organization.count({ where: { id: f.org.id } })).toBe(0);
  });

  it("geht nicht als letzter Inhaber oder mit kommenden Terminen im Team", async () => {
    const [owner, member] = f.hosts;
    await expect(deleteAccount(owner.id)).rejects.toThrow("braucht mindestens einen Inhaber");
    const planned = await book(3, owner, [member.id]);
    await book(-3, member);
    await book(4, owner);
    expect(await upcomingByPerson(f.org.id)).toEqual(new Map([[owner.id, 2], [member.id, 1]]));
    await expect(deleteAccount(member.id)).rejects.toThrow("steht noch ein Termin mit dir an");
    expect((await user(1))?.memberships).toHaveLength(1);
    await db.booking.update({ where: { id: planned.id }, data: { status: "CANCELLED" } });
    await db.booking.deleteMany({ where: { hostId: member.id } });
    await deleteAccount(member.id);
    expect(await user(1)).toBeNull();
  });
});
