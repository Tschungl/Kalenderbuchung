import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const hasDb = !!process.env.DATABASE_URL;
const session = vi.hoisted(() => ({ requireMember: vi.fn(), requireManager: vi.fn(), canManage: (role: string) => role !== "MEMBER" }));
const mail = vi.hoisted(() => ({ sendMail: vi.fn(async (..._args: string[]) => true) }));
vi.mock("@/lib/session", () => session);
vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", async (orig) => ({ ...(await orig<typeof import("next/navigation")>()), redirect: vi.fn() }));
vi.mock("@/lib/mail", async (orig) => ({ ...(await orig<typeof import("@/lib/mail")>()), ...mail }));
vi.mock("@/lib/google", () => ({ getGoogleBusy: vi.fn(async () => []), createGoogleEvent: vi.fn(async () => ({ eventId: "e", meetUrl: null })), cancelGoogleEvent: vi.fn(async () => {}) }));

describe.skipIf(!hasDb)("Aktionen im Dashboard", async () => {
  const { db } = await import("@/lib/db");
  const actions = await import("./actions");
  const team = await import("./team/actions");
  const { createFixture, inDays } = await import("@/test/fixtures");
  let f: Awaited<ReturnType<typeof createFixture>>;

  /** Meldet einen Gastgeber an; der erste ist Inhaber */
  async function signIn(index: number) {
    const user = f.hosts[index];
    const membership = await db.membership.findFirstOrThrow({ where: { userId: user.id } });
    session.requireMember.mockResolvedValue({ org: f.org, user, membership, memberships: [] });
    session.requireManager.mockResolvedValue({ org: f.org, user, membership });
    return membership;
  }
  const form = (values: Record<string, string>) => {
    const data = new FormData();
    for (const [k, v] of Object.entries(values)) data.set(k, v);
    return data;
  };
  const book = async (eventTypeId: string, day: number, hostIndex = 0) =>
    db.booking.create({
      data: {
        organizationId: f.org.id,
        eventTypeId,
        hostId: f.hosts[hostIndex].id,
        startTime: inDays(day, "09:00"),
        endTime: inDays(day, "09:30"),
        attendees: { create: { name: "Kim", email: "kim@example.com" } },
      },
    });

  beforeAll(async () => {
    f = await createFixture("aktionen", 3);
  });
  afterAll(() => f.remove());
  beforeEach(() => mail.sendMail.mockClear());

  it("löscht Meeting-Typen ohne Buchungen, mit Buchungen bleiben Übersicht und Statistik vollständig", async () => {
    await signIn(0);
    const empty = await f.eventType({ slug: "leer" });
    const used = await f.eventType({ slug: "benutzt" });
    const booking = await book(used.id, 3);
    await actions.deleteEventType(empty.id, null, form({}));
    await actions.deleteEventType(used.id, null, form({}));
    expect(await db.eventType.findUnique({ where: { id: empty.id } })).toBeNull();
    expect(await db.booking.findUnique({ where: { id: booking.id } })).toMatchObject({ status: "CONFIRMED" });
    const archived = await db.eventType.findUniqueOrThrow({ where: { id: used.id } });
    expect(archived).toMatchObject({ active: false, archivedAt: expect.any(Date) });
    // Das Kürzel ist wieder frei, und der alte Typ lässt sich nicht versehentlich wieder einblenden
    await f.eventType({ slug: "benutzt" });
    expect(await actions.toggleEventType(used.id, null, form({}))).toMatchObject({ ok: false });
  });

  it("sagt mit Grund ab, aber nur mit Berechtigung und vor dem Termin", async () => {
    const et = await f.eventType();
    const booking = await book(et.id, 4, 0);
    await signIn(1); // Mitglied, nicht Gastgeber dieses Termins
    expect(await actions.cancelBookingFromDashboard(null, form({ id: booking.id }))).toMatchObject({ ok: false, message: "Dafür fehlt dir die Berechtigung." });
    await signIn(0);
    expect(await actions.cancelBookingFromDashboard(null, form({ id: booking.id, reason: "Krank" }))).toMatchObject({ ok: true });
    expect(mail.sendMail.mock.calls.map(([to]) => to)).toEqual(["kim@example.com"]); // der Gastgeber hat selbst abgesagt
    expect(mail.sendMail.mock.calls[0][2]).toContain("Grund: Krank");

    const started = await book(et.id, -1);
    expect(await actions.cancelBookingFromDashboard(null, form({ id: started.id }))).toMatchObject({ ok: false, message: expect.stringContaining("schon begonnen") });
  });

  it("lässt Mitglieder selbst gehen, aber nicht andere entfernen oder den letzten Inhaber", async () => {
    const owner = await db.membership.findFirstOrThrow({ where: { userId: f.hosts[0].id } });
    const me = await signIn(1);
    expect(await team.removeMember(owner.id, null, form({}))).toMatchObject({ ok: false });
    await f.eventType({ hosts: { create: { userId: f.hosts[1].id } } });
    expect(await team.removeMember(me.id, null, form({}))).toMatchObject({ ok: true });
    expect(await db.membership.findUnique({ where: { id: me.id } })).toBeNull();
    expect(await db.eventTypeHost.count({ where: { userId: f.hosts[1].id, eventType: { organizationId: f.org.id } } })).toBe(0);
    await signIn(0);
    expect(await team.removeMember(owner.id, null, form({}))).toMatchObject({ ok: false, message: expect.stringContaining("mindestens einen Inhaber") });
  });

  it("räumt gescheiterte Nacharbeiten nur in der eigenen Organisation weg", async () => {
    await signIn(0);
    const other = await createFixture("fremd");
    const failed = (organizationId: string) =>
      db.job.create({ data: { organizationId, kind: "mail", payload: { to: "x@example.com", subject: "B", text: "T", html: "" }, runAt: new Date(), attempts: 8, failedAt: new Date() } });
    const [mine, again, foreign] = [await failed(f.org.id), await failed(f.org.id), await failed(other.org.id)];
    await actions.settleJob(null, form({ id: String(mine.id), step: "done" }));
    await actions.settleJob(null, form({ id: String(foreign.id), step: "done" }));
    expect(await db.job.findUnique({ where: { id: mine.id } })).toBeNull();
    expect(await db.job.findUnique({ where: { id: foreign.id } })).not.toBeNull();
    expect(mail.sendMail).not.toHaveBeenCalled();
    await actions.settleJob(null, form({ id: String(again.id), step: "retry" }));
    expect(mail.sendMail).toHaveBeenCalledTimes(1);
    expect(await db.job.findUnique({ where: { id: again.id } })).toBeNull();
    await other.remove();
  });
});
