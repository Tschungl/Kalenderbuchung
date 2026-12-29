import { createHmac } from "crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { signPayload } from "./webhooks";

describe("Webhook-Signatur", () => {
  it("signiert t.body mit HMAC-SHA256", () => {
    const sig = signPayload("geheim", '{"a":1}', 1700000000);
    const expected = createHmac("sha256", "geheim").update('1700000000.{"a":1}').digest("hex");
    expect(sig).toBe(`t=1700000000,v1=${expected}`);
  });
});

const hasDb = !!process.env.DATABASE_URL;

describe.skipIf(!hasDb)("Webhook-Auslieferung", async () => {
  const { db } = await import("@/lib/db");
  const { newWebhookSecret } = await import("./webhooks");
  const { enqueueAndRun, webhookJobs } = await import("@/lib/jobs");
  const { decryptSecret } = await import("@/lib/security/crypto");
  const suffix = Date.now().toString(36);
  const calls: { url?: string; headers: http.IncomingHttpHeaders; body: string }[] = [];
  let server: http.Server;
  let base = "";
  let orgId = "";

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c)).on("end", () => {
        calls.push({ url: req.url, headers: req.headers, body });
        res.writeHead(200).end("ok");
      });
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    if (orgId) {
      await db.job.deleteMany({ where: { organizationId: orgId } });
      await db.organization.delete({ where: { id: orgId } });
    }
    server.close();
  });

  it("schickt nur an passende, aktive Webhooks und protokolliert", async () => {
    const org = await db.organization.create({ data: { name: "Hook", slug: `hook-${suffix}` } });
    orgId = org.id;
    const secret = newWebhookSecret();
    expect(secret).not.toContain("whsec_"); // liegt verschlüsselt in der Datenbank
    const a = await db.webhook.create({
      data: { organizationId: org.id, url: `${base}/a`, secret, events: ["booking.created"] },
    });
    await db.webhook.create({
      data: { organizationId: org.id, url: `${base}/b`, secret: "s2", events: ["booking.cancelled"] },
    });
    await db.webhook.create({
      data: { organizationId: org.id, url: `${base}/c`, secret: "s3", events: ["booking.created"], active: false },
    });

    await enqueueAndRun(org.id, await webhookJobs(db, org.id, [{ event: "booking.created", data: { id: "b1" } }]));

    expect(calls.map((c) => c.url)).toEqual(["/a"]);
    const [, t, v1] = /^t=(\d+),v1=([0-9a-f]+)$/.exec(String(calls[0].headers["x-kalender-signature"]))!;
    expect(createHmac("sha256", decryptSecret(secret)).update(`${t}.${calls[0].body}`).digest("hex")).toBe(v1);
    expect(JSON.parse(calls[0].body)).toMatchObject({ event: "booking.created", data: { id: "b1" } });
    const deliveries = await db.webhookDelivery.findMany({ where: { webhookId: a.id } });
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0].statusCode).toBe(200);
  });

  it("wirft nie, auch wenn das Ziel nicht erreichbar ist, und versucht es später noch einmal", async () => {
    await db.webhook.updateMany({ where: { organizationId: orgId }, data: { url: "http://127.0.0.1:1/zu" } });
    await enqueueAndRun(orgId, await webhookJobs(db, orgId, [{ event: "booking.created", data: {} }]));
    const job = await db.job.findFirstOrThrow({ where: { organizationId: orgId } });
    expect(job).toMatchObject({ attempts: 1, failedAt: null });
    expect(job.runAt.getTime()).toBeGreaterThan(Date.now());
    const last = await db.webhookDelivery.findFirst({ where: { webhook: { organizationId: orgId } }, orderBy: { createdAt: "desc" } });
    expect(last?.error).toContain("ECONNREFUSED");
  });
});
