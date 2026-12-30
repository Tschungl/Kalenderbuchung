import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { checkDomainTxt, normalizeDomain } from "./domains";
import { proxy } from "@/proxy";

describe("Eigene Domains", () => {
  it("normalisiert und prüft Domains", () => {
    expect(normalizeDomain("https://Termine.Firma.de/pfad")).toBe("termine.firma.de");
    expect(normalizeDomain("termine.firma.de.")).toBe("termine.firma.de");
    expect(normalizeDomain("localhost")).toBeNull();
    expect(normalizeDomain("-x.de")).toBeNull();
    expect(normalizeDomain("a b.de")).toBeNull();
  });

  it("erkennt den TXT-Eintrag", async () => {
    const resolver = async (name: string) =>
      name === "_kalender.termine.firma.de" ? [["kalender-verify=", "abc"], ["v=spf1"]] : Promise.reject(new Error("ENOTFOUND"));
    expect(await checkDomainTxt("termine.firma.de", "abc", resolver)).toBe(true);
    expect(await checkDomainTxt("termine.firma.de", "xyz", resolver)).toBe(false);
    expect(await checkDomainTxt("andere.de", "abc", resolver)).toBe(false);
  });
});

describe("Middleware für eigene Domains", () => {
  process.env.APP_URL = "https://app.example.com";
  const run = (host: string, path: string) =>
    proxy(new NextRequest(`https://${host}${path}`, { headers: { host } }));

  it("lässt die App-Domain unverändert", () => {
    const res = run("app.example.com", "/beispiel");
    expect(res.headers.get("x-middleware-rewrite")).toBeNull();
  });

  it("gibt jeder Seite eine eigene Skript-Kennung mit", () => {
    const csp = () => run("app.example.com", "/beispiel").headers.get("content-security-policy") ?? "";
    const nonce = (s: string) => /'nonce-([^']+)'/.exec(s)?.[1];
    expect(nonce(csp())).toBeTruthy();
    expect(nonce(csp())).not.toBe(nonce(csp()));
    expect(run("termine.firma.de", "/beratung").headers.get("x-middleware-request-content-security-policy")).toContain("nonce-");
  });

  it("schreibt Kunden-Domains auf /site/<host> um", () => {
    expect(run("termine.firma.de", "/").headers.get("x-middleware-rewrite")).toBe("https://termine.firma.de/site/termine.firma.de");
    expect(run("termine.firma.de", "/beratung").headers.get("x-middleware-rewrite")).toBe(
      "https://termine.firma.de/site/termine.firma.de/beratung",
    );
  });

  it("lässt API und Buchungslinks durch und schickt das Dashboard zur App", () => {
    expect(run("termine.firma.de", "/api/slots").headers.get("x-middleware-rewrite")).toBeNull();
    expect(run("termine.firma.de", "/booking/abc").headers.get("x-middleware-rewrite")).toBeNull();
    for (const path of ["/dashboard/bookings?zeit=woche", "/invite/abc", "/api/auth/signin", "/booking/anfrage/abc", "/verhandlung/freigabe/abc"]) {
      const res = run("termine.firma.de", path);
      expect(res.status, path).toBe(307);
      expect(res.headers.get("location")).toBe(`https://app.example.com${path}`);
    }
  });

  it("lehnt ab, was keine Adresse ist", () => {
    const ask = (host: string, path = "/booking/abc") => proxy(new NextRequest(`https://app.example.com${path}`, { headers: { "x-forwarded-host": host } })).status;
    expect(["a b.de", "firma.de/pfad", "<script>", "a@b.de"].map((host) => ask(host))).toEqual([400, 400, 400, 400]);
    expect(ask("app.example.com", "/booking/%00")).toBe(400);
    expect(["termine.firma.de", "termine.firma.de:8443", "[::1]:3000", "app.example.com"].map((host) => ask(host))).toEqual([200, 200, 200, 200]);
  });

  it("lässt Meeting-Typen heißen, wie sie wollen", () => {
    for (const slug of ["onboarding", "verhandlung", "booking", "embed", "dashboard", "site", "api"]) {
      expect(run("termine.firma.de", `/${slug}`).headers.get("x-middleware-rewrite"), slug).toBe(`https://termine.firma.de/site/termine.firma.de/${slug}`);
    }
  });

  it("zeigt unter einer Domain keine Seiten einer anderen", () => {
    for (const path of ["/site/termine.andere.de", "/site/termine.andere.de/beratung", "/site/termine.firma.de"]) {
      const res = run("termine.firma.de", path);
      expect(res.status, path).toBe(404);
      expect(res.headers.get("x-middleware-rewrite")).toBeNull();
    }
    // Die Seiten erfahren, unter welcher Domain sie stehen. Selbst mitschicken lässt sich das nicht.
    const told = (host: string) =>
      proxy(new NextRequest(`https://${host}/booking/abc?a=1`, { headers: { host, "x-own-domain": "https://gelogen.de/" } })).headers.get("x-middleware-request-x-own-domain");
    expect(told("termine.firma.de")).toBe("https://termine.firma.de/booking/abc?a=1");
    expect(told("app.example.com")).toBeNull();
  });
});
