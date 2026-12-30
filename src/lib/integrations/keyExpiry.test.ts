import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const hasDb = !!process.env.DATABASE_URL;
const mail = vi.hoisted(() => ({ sendMail: vi.fn(async (..._args: string[]) => true) }));
vi.mock("@/lib/mail", async (orig) => ({ ...(await orig<typeof import("@/lib/mail")>()), ...mail }));

describe.skipIf(!hasDb)("Ablauf von API-Schlüsseln", async () => {
  const { db } = await import("@/lib/db");
  const { generateApiKey } = await import("./apiKeys");
  const { warnAboutKeys } = await import("./keyExpiry");
  const { createFixture } = await import("@/test/fixtures");
  let f: Awaited<ReturnType<typeof createFixture>>;
  beforeAll(async () => {
    f = await createFixture("ablauf", 3);
  });
  afterAll(() => f.remove());
  beforeEach(async () => {
    await db.apiKey.deleteMany({ where: { organizationId: f.org.id } });
    vi.clearAllMocks();
  });

  const inDays = (days: number) => new Date(Date.now() + days * 86_400_000);
  const addKey = async (name: string, expiresAt: Date | null, createdById?: string) => {
    const { prefix, hash } = generateApiKey();
    await db.apiKey.create({ data: { organizationId: f.org.id, name, prefix, hash, expiresAt, createdById } });
  };
  const mails = () => mail.sendMail.mock.calls.map(([to, subject, text]) => ({ to, subject, text }));

  it("sagt Inhabern und der Person, die ihn angelegt hat, eine Woche vorher einmal Bescheid", async () => {
    const [owner, , creator] = f.hosts;
    await addKey("n8n", inDays(6), creator.id);
    await addKey("Später", inDays(8), creator.id);
    await addKey("Unbegrenzt", null, creator.id);
    await warnAboutKeys(f.org.id);
    expect(mails().map(({ to, subject }) => `${to} ${subject}`).sort()).toEqual([owner, creator].map(({ email }) => `${email} Der API-Schlüssel „n8n“ läuft bald ab`).sort());
    expect(mails()[0].text).toContain("Danach hat das Programm, das ihn benutzt, keinen Zugriff mehr.");
    expect(mails()[0].text).toContain("Zuletzt genutzt: noch nie");

    await warnAboutKeys(f.org.id);
    expect(mails()).toHaveLength(2);
  });

  it("verliert bei einem Fehler keine Mail und hält die anderen Schlüssel nicht auf", async () => {
    const [owner, , creator] = f.hosts;
    await addKey("Kaputt", inDays(5), creator.id);
    await addKey("n8n", inDays(6), owner.id);
    await db.user.update({ where: { id: creator.id }, data: { timeZone: "Nirgendwo" } });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await warnAboutKeys(f.org.id);
    log.mockRestore();
    expect(mails().map(({ subject }) => subject)).toEqual(["Der API-Schlüssel „n8n“ läuft bald ab"]);

    await db.user.update({ where: { id: creator.id }, data: { timeZone: "UTC" } });
    await warnAboutKeys(f.org.id);
    expect(mails().map(({ to, subject }) => `${to} ${subject}`).slice(1).sort()).toEqual([owner, creator].map(({ email }) => `${email} Der API-Schlüssel „Kaputt“ läuft bald ab`).sort());
  });

  it("sagt es auch, wenn der Server zu dieser Zeit nicht lief", async () => {
    await addKey("n8n", inDays(-1));
    await warnAboutKeys(f.org.id);
    expect(mails()).toMatchObject([{ to: f.hosts[0].email, subject: "Der API-Schlüssel „n8n“ ist abgelaufen" }]);
    expect(mails()[0].text).not.toContain("gilt nur noch bis");
  });
});
