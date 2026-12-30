import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const hasDb = !!process.env.DATABASE_URL;
const mail = vi.hoisted(() => ({ sendMail: vi.fn(async (..._args: string[]) => true) }));
vi.mock("@/lib/mail", async (orig) => ({ ...(await orig<typeof import("@/lib/mail")>()), ...mail }));

describe.skipIf(!hasDb)("Nacharbeiten", async () => {
  const { db } = await import("@/lib/db");
  const { enqueue, enqueueAndRun, failedJobs, retryJob, runDueJobs, runJobs } = await import("./jobs");
  const { createFixture, inDays } = await import("@/test/fixtures");
  let f: Awaited<ReturnType<typeof createFixture>>;
  const letter = (to: string) => ({ kind: "mail" as const, payload: { to, subject: "Betreff", text: "Text", html: "<p>Text</p>" } });
  const jobs = () => db.job.findMany({ where: { organizationId: f.org.id }, orderBy: { id: "asc" } });
  /** Tut so, als wäre die Wartezeit vorbei */
  const makeDue = () => db.job.updateMany({ where: { organizationId: f.org.id }, data: { runAt: new Date(Date.now() - 1000) } });
  const calls = () => mail.sendMail.mock.calls.map(([to]) => to);

  beforeAll(async () => {
    f = await createFixture("nacharbeit");
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await f.remove();
  });
  beforeEach(async () => {
    await db.job.deleteMany({ where: { organizationId: f.org.id } });
    mail.sendMail.mockReset().mockResolvedValue(true);
  });

  it("holt nach, was beim ersten Mal nicht geklappt hat, mit wachsenden Abständen", async () => {
    mail.sendMail.mockRejectedValue(new Error("Mailserver nicht erreichbar"));
    await enqueueAndRun(f.org.id, [letter("a@example.com")]);
    let [job] = await jobs();
    expect(job).toMatchObject({ attempts: 1, failedAt: null, lastError: "Mailserver nicht erreichbar" });
    const firstWait = job.runAt.getTime() - Date.now();

    await makeDue();
    await runDueJobs(f.org.id);
    [job] = await jobs();
    expect(job.attempts).toBe(2);
    expect(job.runAt.getTime() - Date.now()).toBeGreaterThan(firstWait);

    mail.sendMail.mockResolvedValue(true);
    await runDueJobs(f.org.id);
    expect(calls()).toHaveLength(2); // noch nicht wieder dran
    await makeDue();
    await runDueJobs(f.org.id);
    expect(calls()).toHaveLength(3);
    expect(await jobs()).toHaveLength(0);
    // Kam eine davon doch schon an, erkennen Postfächer die Wiederholung an Kennung und Zeit
    const identities = (mail.sendMail.mock.calls as unknown as unknown[][]).map((call) => call[4]);
    expect(identities[0]).toMatchObject({ id: expect.stringMatching(/^[\w-]{36}$/), createdAt: expect.any(String) });
    expect(identities).toEqual([identities[0], identities[0], identities[0]]);
  });

  it("gibt bei einer unbekannten Adresse sofort auf und zeigt es im Dashboard", async () => {
    mail.sendMail.mockRejectedValue(Object.assign(new Error("550 Unknown user"), { code: "EENVELOPE", responseCode: 550 }));
    await enqueueAndRun(f.org.id, [letter("vertippt@example.com")]);
    const [job] = await jobs();
    expect(job.failedAt).not.toBeNull();
    expect(await failedJobs(f.org.id)).toEqual([{ id: job.id, text: { de: "E-Mail an vertippt@example.com: Betreff", en: "Email to vertippt@example.com: Betreff" }, error: "550 Unknown user" }]);
    await makeDue();
    await runDueJobs(f.org.id);
    expect(calls()).toHaveLength(1);

    mail.sendMail.mockResolvedValue(true);
    await retryJob("andere-organisation", job.id);
    expect(calls()).toHaveLength(1);
    await retryJob(f.org.id, job.id);
    expect(calls()).toHaveLength(2);
    expect(await jobs()).toHaveLength(0);
  });

  it("verschickt nichts, was sich erledigt hat", async () => {
    const et = await f.eventType();
    const booking = await db.booking.create({
      data: { organizationId: f.org.id, eventTypeId: et.id, hostId: f.hosts[0].id, startTime: inDays(3, "09:00"), endTime: inDays(3, "09:30"), status: "CANCELLED" },
    });
    const confirmation = letter("k@example.com");
    await enqueueAndRun(f.org.id, [
      { ...confirmation, payload: { ...confirmation.payload, onlyIf: { bookingId: booking.id, status: "CONFIRMED" } } },
      { ...letter("spaet@example.com"), expiresAt: new Date(Date.now() - 1000) },
      { ...confirmation, payload: { ...confirmation.payload, to: "absage@example.com", onlyIf: { bookingId: booking.id, status: "CANCELLED" } } },
    ]);
    expect(calls()).toEqual(["absage@example.com"]);
    expect(await jobs()).toHaveLength(0);
  });

  it("erledigt jeden Eintrag nur einmal, auch wenn mehrere Instanzen gleichzeitig arbeiten", async () => {
    const ids = await enqueue(db, f.org.id, Array.from({ length: 30 }, (_, i) => letter(`m${i}@example.com`)));
    // Frische Einträge gehören dem Versuch direkt nach der Anfrage
    await runDueJobs(f.org.id);
    expect(calls()).toHaveLength(0);
    await makeDue();
    await Promise.all([runDueJobs(f.org.id), runDueJobs(f.org.id), runJobs(ids), runJobs(ids)]);
    expect(calls().sort()).toEqual(ids.map((_, i) => `m${i}@example.com`).sort());
  });

  it("gibt nach dem letzten Versuch auf", async () => {
    mail.sendMail.mockRejectedValue(new Error("weiterhin nicht erreichbar"));
    const [id] = await enqueue(db, f.org.id, [letter("a@example.com")]);
    await runJobs([id]);
    for (let i = 0; i < 12; i++) {
      await makeDue();
      await runDueJobs(f.org.id);
    }
    const [job] = await jobs();
    expect(job.failedAt).not.toBeNull();
    expect(calls()).toHaveLength(8);
  });
});
