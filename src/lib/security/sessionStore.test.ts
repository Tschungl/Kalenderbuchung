import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const hasDb = !!process.env.DATABASE_URL;

describe.skipIf(!hasDb)("Speicher für Anmeldungen", async () => {
  vi.stubEnv("AUTH_SECRET", "test-geheimnis-test-geheimnis-test");
  const { db } = await import("@/lib/db");
  const { hashSessionToken, protectStoredSecrets, secureAdapter } = await import("./sessionStore");
  const { decryptSecret, isEncrypted } = await import("./crypto");
  const adapter = secureAdapter(db);
  const suffix = Date.now().toString(36);
  let userId = "";

  beforeAll(async () => {
    userId = (await db.user.create({ data: { email: `sitzung-${suffix}@example.com` } })).id;
  });
  afterAll(async () => {
    await db.user.delete({ where: { id: userId } });
    vi.unstubAllEnvs();
  });

  it("speichert von Sitzungen nur eine Prüfsumme", async () => {
    const sessionToken = `geheim-${suffix}`;
    const created = await adapter.createSession!({ sessionToken, userId, expires: new Date(Date.now() + 3600_000) });
    expect(created.sessionToken).toBe(sessionToken); // damit kommt das Cookie zum Browser
    const row = await db.session.findFirstOrThrow({ where: { userId } });
    expect(row.sessionToken).toBe(hashSessionToken(sessionToken));

    expect((await adapter.getSessionAndUser!(sessionToken))?.user.id).toBe(userId);
    // Der Wert aus der Datenbank taugt nicht zum Anmelden
    expect(await adapter.getSessionAndUser!(row.sessionToken)).toBeNull();

    const later = new Date(Date.now() + 7200_000);
    expect((await adapter.updateSession!({ sessionToken, expires: later }))?.sessionToken).toBe(sessionToken);
    await adapter.deleteSession!(sessionToken);
    await adapter.deleteSession!(sessionToken); // zweimal abmelden ist kein Fehler
    expect(await adapter.getSessionAndUser!(sessionToken)).toBeNull();
  });

  it("verschlüsselt Kalender-Zugänge beim Verknüpfen und wirft das ID-Token weg", async () => {
    await adapter.linkAccount!({
      userId, type: "oidc", provider: "google", providerAccountId: `neu-${suffix}`,
      access_token: "zugriff", refresh_token: "dauerhaft", id_token: "name-und-adresse",
    });
    const account = await db.account.findFirstOrThrow({ where: { providerAccountId: `neu-${suffix}` } });
    expect(isEncrypted(account.access_token!) && isEncrypted(account.refresh_token!)).toBe(true);
    expect(decryptSecret(account.refresh_token)).toBe("dauerhaft");
    expect(account.id_token).toBeNull();
  });

  it("schützt Altbestände beim Start, mehrfaches Starten ändert nichts mehr", async () => {
    await db.account.create({
      data: { userId, type: "oidc", provider: "google", providerAccountId: `alt-${suffix}`, access_token: "alt-a", refresh_token: "alt-r", id_token: "x" },
    });
    await db.session.create({ data: { sessionToken: `alt-${suffix}`, userId, expires: new Date(Date.now() + 3600_000) } });
    const org = await db.organization.create({
      data: { name: "Alt", slug: `alt-${suffix}`, webhooks: { create: { url: "https://example.com", secret: "whsec_alt", events: [] } } },
      include: { webhooks: true },
    });

    const first = await protectStoredSecrets(db);
    expect(first.accounts).toBeGreaterThanOrEqual(1);
    const account = await db.account.findFirstOrThrow({ where: { providerAccountId: `alt-${suffix}` } });
    expect(decryptSecret(account.access_token)).toBe("alt-a");
    expect(isEncrypted(account.refresh_token!)).toBe(true);
    expect(account.id_token).toBeNull();
    expect((await adapter.getSessionAndUser!(`alt-${suffix}`))?.user.id).toBe(userId); // niemand wird abgemeldet
    const hook = await db.webhook.findUniqueOrThrow({ where: { id: org.webhooks[0].id } });
    expect(decryptSecret(hook.secret)).toBe("whsec_alt");

    await protectStoredSecrets(db);
    expect((await db.account.findFirstOrThrow({ where: { providerAccountId: `alt-${suffix}` } })).refresh_token).toBe(account.refresh_token);
    await db.organization.delete({ where: { id: org.id } });
  });
});
