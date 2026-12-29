import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node:dns", async (original) => {
  const real = await original<typeof import("node:dns")>();
  const lookup = (host: string, options: { all?: boolean }, done: (e: null, a: unknown) => void) =>
    done(null, [{ address: host === "intern.example.com" ? "10.0.0.5" : "93.184.216.34", family: 4 }]);
  return { ...real, lookup, default: { ...real, lookup } };
});

import { decryptSecret, encryptSecret, isEncrypted, safeEqual } from "./crypto";
import { contentSecurityPolicy, securityHeaders } from "./headers";
import { clientIp, limited, normalizeIp, readJson } from "./http";
import { isPrivateAddress, isPublicUrl, postToCustomer } from "./outbound";
import { RULES, resetRateLimits, take } from "./rateLimit";

afterEach(() => vi.unstubAllEnvs());

describe("Verschlüsselte Zugangsschlüssel", () => {
  beforeEach(() => vi.stubEnv("ENCRYPTION_KEY", "schluessel-eins"));

  it("verschlüsselt jedes Mal anders und lässt sich zurücklesen", () => {
    const a = encryptSecret("ya29.geheim");
    expect(a).not.toContain("geheim");
    expect(isEncrypted(a)).toBe(true);
    expect(encryptSecret("ya29.geheim")).not.toBe(a);
    expect(decryptSecret(a)).toBe("ya29.geheim");
    expect(encryptSecret(a)).toBe(a); // nie doppelt
  });

  it("liest Altwerte im Klartext und lässt Leeres leer", () => {
    expect(decryptSecret("alter-klartext")).toBe("alter-klartext");
    expect(decryptSecret(null)).toBeNull();
    expect(encryptSecret(undefined)).toBeUndefined();
  });

  it("erkennt Veränderungen und falsche Schlüssel", () => {
    const stored = encryptSecret("geheim");
    const broken = stored.slice(0, -2) + (stored.endsWith("AA") ? "BB" : "AA");
    expect(() => decryptSecret(broken)).toThrow(/neu anmelden/);
    vi.stubEnv("ENCRYPTION_KEY", "schluessel-zwei");
    expect(() => decryptSecret(stored)).toThrow(/neu anmelden/);
  });

  it("nimmt AUTH_SECRET, wenn es keinen eigenen Schlüssel gibt", () => {
    vi.stubEnv("ENCRYPTION_KEY", "");
    vi.stubEnv("AUTH_SECRET", "anmeldung");
    expect(decryptSecret(encryptSecret("x"))).toBe("x");
    vi.stubEnv("AUTH_SECRET", "");
    expect(() => encryptSecret("x")).toThrow(/AUTH_SECRET/);
  });

  it("vergleicht Geheimnisse unterschiedlicher Länge ohne Fehler", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abcd")).toBe(false);
    expect(safeEqual("", "abc")).toBe(false);
  });
});

describe("Schutz vor Massenanfragen", () => {
  beforeEach(resetRateLimits);

  it("sperrt nach dem Kontingent und füllt es mit der Zeit auf", () => {
    const { limit, windowMs } = RULES.booking;
    for (let i = 0; i < limit; i++) expect(take("booking", "a", 0).ok).toBe(true);
    const denied = take("booking", "a", 0);
    expect(denied).toEqual({ ok: false, retryAfter: windowMs / limit / 1000 });
    expect(take("booking", "b", 0).ok).toBe(true); // andere Besucher sind nicht betroffen
    expect(take("booking", "a", windowMs / limit).ok).toBe(true);
    expect(take("booking", "a", windowMs / limit).ok).toBe(false);
  });

  it("antwortet mit 429 und Wartezeit", async () => {
    const req = () => new Request("http://x/api", { headers: { "x-forwarded-for": "198.51.100.7" } });
    for (let i = 0; i < RULES.negotiation.limit; i++) expect(limited(req(), "negotiation")).toBeNull();
    const res = limited(req(), "negotiation")!;
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("zählt die Adresse, die der eigene Proxy gesehen hat, nicht die erfundene davor", () => {
    const ip = (xff: string) => clientIp(new Headers({ "x-forwarded-for": xff }));
    expect(ip("1.1.1.1, 93.184.216.34")).toBe("93.184.216.34");
    expect(ip("93.184.216.34")).toBe("93.184.216.34");
    // Zweiter Proxy im Docker-Netz davor: seine private Adresse zählt nicht als Besucher
    expect(ip("1.1.1.1, 93.184.216.34, 172.18.0.3")).toBe("93.184.216.34");
    expect(ip("192.168.0.9")).toBe("192.168.0.9");
    vi.stubEnv("TRUSTED_PROXIES", "2");
    expect(ip("1.1.1.1, 93.184.216.34, 104.16.0.1")).toBe("93.184.216.34");
    expect(ip("93.184.216.34")).toBe("93.184.216.34");
    expect(clientIp(new Headers())).toBe("unbekannt");
  });

  it("fasst IPv6-Anschlüsse zusammen", () => {
    expect(normalizeIp("2001:db8:1:2:3:4:5:6")).toBe("2001:db8:1:2::/64");
    expect(normalizeIp("2001:db8:1:2::9")).toBe("2001:db8:1:2::/64");
    expect(normalizeIp("2001:0db8:0001:0002::9")).toBe("2001:db8:1:2::/64");
    expect(normalizeIp("::ffff:203.0.113.9")).toBe("203.0.113.9");
  });
});

describe("Eingaben mit Größenlimit", () => {
  const post = (body: string) => new Request("http://x", { method: "POST", body });

  it("liest JSON und verwirft Kaputtes, Leeres und zu Großes", async () => {
    expect(await readJson(post('{"a":1}'))).toEqual({ a: 1 });
    expect(await readJson(post("{kaputt"))).toBeNull();
    expect(await readJson(new Request("http://x", { method: "POST" }))).toBeNull();
    expect(await readJson(post(JSON.stringify("x".repeat(200))), 100)).toBeNull();
  });

  it("entfernt Zeichen, die die Datenbank ablehnt", async () => {
    expect(await readJson(post('{"name":"Kim\\u0000 \\ud83d\\ude00","org":"\\ud800"}'))).toEqual({ name: "Kim 😀", org: "\ufffd" });
  });

  it("zählt auch ohne Längenangabe mit", async () => {
    const stream = new ReadableStream({
      pull(controller) {
        controller.enqueue(new TextEncoder().encode("x".repeat(1000)));
      },
    });
    const req = new Request("http://x", { method: "POST", body: stream, duplex: "half" } as RequestInit);
    expect(await readJson(req, 5000)).toBeNull();
  });
});

describe("Aufrufe an Kundenadressen", () => {
  let server: http.Server;
  let base = "";
  const seen: { headers: http.IncomingHttpHeaders; body: string }[] = [];
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url === "/langsam") return;
      let body = "";
      req.on("data", (c) => (body += c)).on("end", () => {
        seen.push({ headers: req.headers, body });
        if (req.url === "/weiter") res.writeHead(302, { location: "http://127.0.0.1/intern" }).end();
        else res.writeHead(201).end("ok");
      });
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  it("schickt den Inhalt und liefert den Statuscode, ohne Weiterleitungen zu folgen", async () => {
    expect(await postToCustomer(`${base}/ok`, '{"ü":1}', { "X-Test": "1" })).toBe(201);
    expect(seen.at(-1)).toMatchObject({ body: '{"ü":1}', headers: { "x-test": "1" } });
    expect(await postToCustomer(`${base}/weiter`, "{}", {})).toBe(302);
  });

  it("gibt nach der Wartezeit auf", async () => {
    await expect(postToCustomer(`${base}/langsam`, "{}", {}, 100)).rejects.toThrow(/Keine Antwort/);
  });

  it("sperrt im Betrieb interne Ziele, auch wenn nur der Name darauf zeigt", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(isPublicUrl("https://hooks.example.com/x")).toBe(true);
    for (const url of ["http://hooks.example.com/x", "https://localhost/x", "https://db:5432/", "https://nas.local/", "https://10.1.2.3/", "https://[::1]/", "https://[fd00::1]/", "https://169.254.169.254/latest", "https://a:b@example.com/", "https://2130706433/", "kein url"]) {
      expect(isPublicUrl(url), url).toBe(false);
    }
    await expect(postToCustomer(`${base}/ok`, "{}", {})).rejects.toThrow(/nicht erlaubt/);
    await expect(postToCustomer("https://intern.example.com/x", "{}", {})).rejects.toThrow(/nicht erlaubt/);
    vi.stubEnv("WEBHOOK_ALLOW_PRIVATE", "1");
    expect(isPublicUrl("http://nas.local/hook")).toBe(true);
  });

  it("kennt private Netze", () => {
    for (const ip of ["127.0.0.1", "10.0.0.1", "172.31.255.255", "192.168.0.1", "100.64.0.1", "0.0.0.0", "::1", "fe80::1", "fd12::1", "::ffff:10.0.0.1", "kein-ip"]) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
    for (const ip of ["93.184.216.34", "172.32.0.1", "2a00:1450:4001:82a::200e"]) expect(isPrivateAddress(ip), ip).toBe(false);
  });
});

describe("Sicherheits-Kopfzeilen", () => {
  const ctx = { pathname: "/muster/beratung", nonce: "abc123", secure: true };

  it("lässt nur Skripte mit Einmal-Kennung zu", () => {
    const csp = contentSecurityPolicy(ctx);
    expect(csp).toContain("script-src 'self' 'nonce-abc123' 'strict-dynamic';");
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).toContain("frame-ancestors 'self'");
    expect(csp).toContain("object-src 'none'");
  });

  it("erlaubt das Einbetten nur auf den Einbettungsseiten", () => {
    const embed = securityHeaders({ ...ctx, pathname: "/embed/muster/beratung" });
    expect(embed["Content-Security-Policy"]).toContain("frame-ancestors *");
    expect(embed["X-Frame-Options"]).toBeUndefined();
    expect(securityHeaders(ctx)["X-Frame-Options"]).toBe("SAMEORIGIN");
    expect(securityHeaders({ ...ctx, pathname: "/embedding" })["X-Frame-Options"]).toBe("SAMEORIGIN");
  });

  it("verlangt https nur, wenn der Aufruf über https kam", () => {
    expect(securityHeaders(ctx)["Strict-Transport-Security"]).toBeTruthy();
    expect(securityHeaders({ ...ctx, secure: false })["Strict-Transport-Security"]).toBeUndefined();
  });

  it("hält geheime Links aus Suchmaschinen heraus", () => {
    expect(securityHeaders({ ...ctx, pathname: "/booking/xyz" })["X-Robots-Tag"]).toContain("noindex");
    expect(securityHeaders(ctx)["X-Robots-Tag"]).toBeUndefined();
  });
});
