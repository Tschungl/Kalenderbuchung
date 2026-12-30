import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { appHost, appUrl } from "./appUrl";
import { environmentFindings } from "./environment";

const good = {
  DATABASE_URL: "postgresql://x", AUTH_SECRET: "x".repeat(44), APP_URL: "https://termine.example.com", AUTH_GOOGLE_ID: "id", AUTH_GOOGLE_SECRET: "geheim",
  SMTP_HOST: "smtp.example.com", MAIL_FROM: "termine@firma.de",
};
const texts = (env: Record<string, string | undefined>) => environmentFindings(env).map((f) => f.text.de).join(" ");

afterEach(() => vi.unstubAllEnvs());

describe("Prüfung der Einstellungen beim Start", () => {
  it("schweigt, wenn alles passt", () => {
    expect(environmentFindings(good)).toEqual([]);
    expect(environmentFindings({ ...good, APP_URL: "http://localhost:3000", SMTP_HOST: "", DEMO_CALENDAR: "1" })).toEqual([]);
  });

  it("nennt fehlende und gefährliche Werte", () => {
    expect(environmentFindings({}).length).toBeGreaterThanOrEqual(4);
    expect(texts({ ...good, DEMO_CALENDAR: "1" })).toContain("DEMO_CALENDAR");
    expect(texts({ ...good, APP_URL: "http://termine.example.com" })).toContain("https");
    expect(texts({ ...good, SMTP_HOST: undefined })).toContain("SMTP_HOST");
    expect(texts({ ...good, MAIL_FROM: "termine@example.com" })).toContain("MAIL_FROM");
    expect(texts({ ...good, AUTH_SECRET: "kurz" })).toContain("AUTH_SECRET");
    expect(texts({ ...good, AUTH_GOOGLE_SECRET: "" })).toContain("AUTH_GOOGLE_SECRET");
    expect(texts({ ...good, DISABLE_REMINDER_LOOP: "1" })).toContain("CRON_SECRET");
  });
});

describe("Adresse der App", () => {
  it("verzeiht übliche Tippfehler", () => {
    for (const given of ["https://termine.firma.de", "https://termine.firma.de/", " termine.firma.de ", "HTTPS://Termine.Firma.de/start"]) {
      expect(appUrl({ APP_URL: given }), given).toBe("https://termine.firma.de");
    }
    expect(appUrl({ APP_URL: "http://localhost:3000/" })).toBe("http://localhost:3000");
  });

  it("nimmt AUTH_URL, wenn APP_URL leer ist, und stürzt bei Unsinn nicht ab", () => {
    expect(appUrl({ APP_URL: "", AUTH_URL: "https://a.de" })).toBe("https://a.de");
    for (const given of [undefined, "", "https://", "http://:80"]) expect(appUrl({ APP_URL: given }), given).toBe("http://localhost:3000");
    vi.stubEnv("APP_URL", "https://termine.firma.de");
    expect(appHost()).toBe("termine.firma.de");
  });
});

describe("Vorlage .env.example", () => {
  const template = Object.fromEntries(
    readFileSync(".env.example", "utf8").split("\n").filter((line) => /^[A-Z_]+=/.test(line)).map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
  );

  it("schaltet mit ihren leeren Einträgen nichts ab", async () => {
    for (const [name, value] of Object.entries(template)) if (name !== "DATABASE_URL") vi.stubEnv(name, value);
    vi.resetModules();
    const { NEGOTIATION_MODEL } = await import("./negotiation/agent");
    expect(NEGOTIATION_MODEL).toMatch(/^claude-/);
  });

  it("nennt jede Einstellung, die die App liest", async () => {
    const { globSync } = await import("node:fs");
    const used = new Set(
      globSync("src/**/*.{ts,tsx}").filter((file) => !file.includes(".test.")).flatMap((file) => [...readFileSync(file, "utf8").matchAll(/\b(?:process\.env|env)\.([A-Z][A-Z_]+)|\b([A-Z][A-Z_]+): \w+[^}]*\} = process\.env/g)].map((m) => m[1] ?? m[2])),
    );
    // Setzen Next.js, das Dockerfile oder docker-compose.yml selbst, AUTH_URL ist nur noch für ältere Installationen da
    for (const own of ["NODE_ENV", "NEXT_RUNTIME", "APP_VERSION", "BACKUP_DIR", "AUTH_URL"]) used.delete(own);
    expect([...used].filter((name) => !(name in template)).sort()).toEqual([]);
  });
});
