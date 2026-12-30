import { mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { createServer, type AddressInfo, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const APP = "https://termine.firma.de";
const SETTINGS = {
  APP_URL: APP, AUTH_SECRET: "s".repeat(44), AUTH_GOOGLE_ID: "google-id", AUTH_GOOGLE_SECRET: "streng-geheim", SMTP_HOST: "", MAIL_FROM: "termine@firma.de",
  TRUSTED_PROXIES: "1", IMPRINT_URL: "", PRIVACY_URL: "", SIGNUP_ALLOWED: "", OPERATOR_EMAILS: "", BACKUP_DIR: "", AUTH_MICROSOFT_ENTRA_ID_ID: "", ZOOM_CLIENT_ID: "", ANTHROPIC_API_KEY: "",
};
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

/** Antworten der Außenwelt, je Test angepasst */
let world: Record<string, (init: RequestInit, url: URL) => Response | Promise<Response>>;
/** Was in der Datenbank steht. Nicht die echte, denn gleichzeitig laufende Tests legen dort Personen und Webhooks an, verschlüsselt mit einem anderen AUTH_SECRET. */
let stored: string | null;
let people: number;

/** Prüft mit frisch geladener App, weil der Mailversand seine Einstellungen beim Laden liest. Liefert die Ergebnisse nach Namen. */
async function check(testMail?: string) {
  vi.resetModules();
  const { db } = await import("./db");
  vi.spyOn(db.account, "findFirst").mockResolvedValue({ refresh_token: stored } as never);
  vi.spyOn(db.zoomConnection, "findFirst").mockResolvedValue(null);
  vi.spyOn(db.webhook, "findFirst").mockResolvedValue(null);
  vi.spyOn(db.user, "count").mockResolvedValue(people as never);
  const setup = await import("./setupCheck");
  vi.stubGlobal("fetch", async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const answer = world[url.host];
    if (!answer) throw new Error(`Unerwarteter Aufruf: ${url}`);
    return answer(init, url);
  });
  // Der Reverse Proxy hängt die echte Adresse des Besuchers an
  world["termine.firma.de"] ??= (init, url) => {
    const headers = new Headers(init.headers);
    headers.set("x-forwarded-for", `${headers.get("x-forwarded-for")}, 198.41.0.4`);
    return json(setup.echoFor(url.searchParams.get("echo")!, headers));
  };
  const checks = await setup.checkSetup({ testMail });
  expect(JSON.stringify(checks)).not.toContain("streng-geheim");
  return Object.fromEntries(checks.map((c) => [c.name.de, { ...c, name: c.name.de, text: c.text.de }]));
}

beforeEach(() => {
  for (const [name, value] of Object.entries(SETTINGS)) vi.stubEnv(name, value);
  stored = null;
  people = 1;
  world = { "oauth2.googleapis.com": () => json({ error: "invalid_grant", error_description: "Malformed auth code." }, 400) };
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe.skipIf(!process.env.DATABASE_URL)("Einrichtungsprüfung", () => {
  it("bestätigt, was funktioniert, und nennt die Weiterleitungs-URI", async () => {
    stored = (await import("./security/crypto")).encryptSecret("zugang");
    const result = await check();
    expect(result.Datenbank).toMatchObject({ state: "ok" });
    expect(result.Schlüssel).toMatchObject({ state: "ok" });
    expect(result.Adresse).toMatchObject({ state: "ok" });
    expect(result.Google).toMatchObject({ state: "ok", text: expect.stringContaining(`${APP}/api/auth/callback/google`) });
    expect(result["E-Mail"]).toMatchObject({ state: "error", text: expect.stringContaining("SMTP_HOST") });
    for (const optional of ["Microsoft", "Zoom", "KI-Assistent"]) expect(result[optional].state, optional).toBe("off");
    for (const name of ["Neue Konten", "Impressum"]) expect(result[name].state, name).toBe("hint");
  });

  describe("Adresse", () => {
    const at = async (answer: (typeof world)[string]) => {
      world["termine.firma.de"] = answer;
      return (await check()).Adresse;
    };
    const failing = (code: string) => () => Promise.reject(Object.assign(new TypeError("fetch failed"), { cause: { code } }));

    it("erklärt, warum sie nicht erreichbar ist", async () => {
      expect(await at(failing("ENOTFOUND"))).toMatchObject({ state: "error", text: expect.stringContaining("DNS-Eintrag") });
      expect(await at(failing("CERT_HAS_EXPIRED"))).toMatchObject({ state: "error", text: expect.stringContaining("abgelaufen") });
      expect(await at(failing("ETIMEDOUT"))).toMatchObject({ state: "hint", text: expect.stringContaining("Handy") });
      expect(await at(failing("ECONNRESET"))).toMatchObject({ state: "error", text: expect.stringContaining("ECONNRESET") });
    });

    it("erkennt fremde Seiten und eine vorgeschaltete Anmeldung", async () => {
      expect(await at(() => new Response("<html>nginx</html>"))).toMatchObject({ state: "error", text: expect.stringContaining("etwas anderes") });
      const login = await at(() => new Response(null, { status: 302, headers: { location: "https://login.firma.de/auth?geheim=1" } }));
      expect(login).toMatchObject({ state: "error", text: expect.stringContaining("leitet um auf https://login.firma.de/auth.") });
    });

    it("bemerkt, wenn Besucher ihre Adresse fälschen können", async () => {
      vi.stubEnv("TRUSTED_PROXIES", "2");
      expect((await check()).Adresse).toMatchObject({ state: "error", text: expect.stringContaining("TRUSTED_PROXIES") });
    });

    it("bemerkt, wenn hinter Cloudflare alle Besucher gleich aussehen", async () => {
      expect(await at(() => json({ visitor: "172.70.1.2", cloudflare: "198.41.0.4" }))).toMatchObject({ state: "hint", text: expect.stringContaining("TRUSTED_PROXIES=2") });
    });
  });

  it("erkennt abgelehnte Zugangsdaten", async () => {
    vi.stubEnv("AUTH_MICROSOFT_ENTRA_ID_ID", "ms-id");
    vi.stubEnv("AUTH_MICROSOFT_ENTRA_ID_SECRET", "streng-geheim");
    vi.stubEnv("AUTH_MICROSOFT_ENTRA_ID_ISSUER", "https://login.microsoftonline.com/common/v2.0");
    vi.stubEnv("ZOOM_CLIENT_ID", "zoom-id");
    vi.stubEnv("ZOOM_CLIENT_SECRET", "streng-geheim");
    world["oauth2.googleapis.com"] = () => json({ error: "invalid_client", error_description: "The OAuth client was not found." }, 401);
    world["login.microsoftonline.com"] = () => json({ error: "invalid_client", error_description: "AADSTS7000215: Invalid client secret provided. Trace ID: x", error_codes: [7000215] }, 401);
    world["zoom.us"] = () => json({ error: "invalid_client", reason: "Invalid client_id or client_secret" }, 401);
    const wrong = await check();
    expect(wrong.Google).toMatchObject({ state: "error", text: expect.stringContaining("The OAuth client was not found") });
    expect(wrong.Microsoft).toMatchObject({ state: "error", text: expect.stringContaining("Wert des Clientschlüssels") });
    expect(wrong.Zoom).toMatchObject({ state: "error", text: expect.stringContaining("Invalid client_id") });

    world["oauth2.googleapis.com"] = () => json({ error: "redirect_uri_mismatch" }, 400);
    world["login.microsoftonline.com"] = () => json({ token_type: "Bearer", access_token: "streng-geheim" });
    world["zoom.us"] = () => json({ error: "invalid_request", reason: "Invalid authorization code pruefung" }, 400);
    vi.stubEnv("SIGNUP_ALLOWED", "firma.de");
    const right = await check();
    expect(right.Google).toMatchObject({ state: "error", text: expect.stringContaining(`${APP}/api/auth/callback/google`) });
    expect(right.Microsoft).toMatchObject({ state: "ok", text: expect.stringContaining(`${APP}/api/auth/callback/microsoft-entra-id`) });
    expect(right.Zoom).toMatchObject({ state: "ok" });
    expect(right["Neue Konten"]).toMatchObject({ state: "hint", text: expect.stringContaining("Mandanten-ID") });

    world["oauth2.googleapis.com"] = () => new Response("<h1>Bad Gateway</h1>", { status: 502 });
    expect((await check()).Google).toEqual({ name: "Google", state: "error", text: "Prüfung fehlgeschlagen: oauth2.googleapis.com antwortet unerwartet (Status 502)" });
  });

  it("probiert den KI-Assistenten mit einer echten Anfrage aus", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "streng-geheim");
    vi.stubEnv("NEGOTIATION_MODEL", "");
    const asked = vi.fn();
    const fail = (status: number, type: string, message: string) => json({ type: "error", error: { type, message } }, status);
    world["api.anthropic.com"] = (init) => {
      asked(JSON.parse(String(init.body)));
      return json({ id: "m", type: "message", role: "assistant", content: [], model: "x", stop_reason: "max_tokens", usage: { input_tokens: 8, output_tokens: 1 } });
    };
    expect((await check())["KI-Assistent"]).toMatchObject({ state: "ok" });
    expect(asked).toHaveBeenCalledWith(expect.objectContaining({ max_tokens: 1, model: expect.stringMatching(/^claude-/) }));
    world["api.anthropic.com"] = () => fail(401, "authentication_error", "invalid x-api-key");
    expect((await check())["KI-Assistent"]).toMatchObject({ state: "error", text: expect.stringContaining("ANTHROPIC_API_KEY") });
    world["api.anthropic.com"] = () => fail(404, "not_found_error", "model: x");
    expect((await check())["KI-Assistent"]).toMatchObject({ state: "error", text: expect.stringContaining("NEGOTIATION_MODEL") });
    world["api.anthropic.com"] = () => fail(400, "invalid_request_error", "Your credit balance is too low");
    expect((await check())["KI-Assistent"]).toMatchObject({ state: "error", text: expect.stringContaining("credit balance is too low") });
  });

  it("sieht nach, ob die Datensicherung läuft", async () => {
    expect((await check()).Datensicherung.state).toBe("off");
    const folder = await mkdtemp(join(tmpdir(), "sicherung-"));
    try {
      vi.stubEnv("BACKUP_DIR", folder);
      expect((await check()).Datensicherung).toMatchObject({ state: "error", text: expect.stringContaining("Noch keine") });
      const file = join(folder, "kalender-2026-12-29.dump");
      await writeFile(file, "x");
      expect((await check()).Datensicherung).toMatchObject({ state: "ok" });
      const old = new Date(Date.now() - 50 * 3_600_000);
      await utimes(file, old, old);
      expect((await check()).Datensicherung).toMatchObject({ state: "error", text: expect.stringContaining("50 Stunden") });
    } finally {
      await rm(folder, { recursive: true });
    }
  });

  it("rät vor der ersten Anmeldung zu einem eigenen Schlüssel", async () => {
    people = 0;
    expect((await check()).Schlüssel).toMatchObject({ state: "hint", text: expect.stringContaining("ENCRYPTION_KEY") });
    vi.stubEnv("ENCRYPTION_KEY", Buffer.alloc(32, 7).toString("base64"));
    expect((await check()).Schlüssel).toMatchObject({ state: "ok" });
  });

  it("sagt, wer die Seite „Betrieb“ sieht", async () => {
    expect((await check()).Betreiber).toMatchObject({ state: "off", text: expect.stringContaining("OPERATOR_EMAILS") });
    vi.stubEnv("OPERATOR_EMAILS", "kim@firma.de");
    // Eine Person hat sich mit dieser Adresse angemeldet, aber nicht bewiesen, dass sie ihr gehört
    expect((await check()).Betreiber).toMatchObject({ state: "hint", text: expect.stringContaining("Mandanten-ID") });
    people = 0;
    expect((await check()).Betreiber).toMatchObject({ state: "ok", text: expect.stringContaining("kim@firma.de") });
  });

  it("fragt auf Wunsch keine anderen Server", async () => {
    world = {};
    const { checkSetup } = await import("./setupCheck");
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("Unerwarteter Aufruf"))));
    const names = (await checkSetup({ remote: false })).map((c) => c.name.de);
    expect(names).toEqual(expect.arrayContaining(["Datenbank", "Hintergrund", "Datensicherung"]));
    expect(names).not.toContain("Google");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("bemerkt einen gewechselten Schlüssel", async () => {
    stored = "enc1:mit-einem-anderen-schluessel-gespeichert-mit-einem-anderen-schluessel";
    expect((await check()).Schlüssel).toMatchObject({ state: "error", text: expect.stringContaining("Den alten Wert wieder eintragen") });
  });
});

describe.skipIf(!process.env.DATABASE_URL)("Prüfung des Mailservers", () => {
  /** Mailserver, der nur kim/richtig kennt und Absender von firma.de annimmt */
  const received: string[] = [];
  const server: Server = createServer((socket) => {
    let data = false;
    socket.on("error", () => {});
    socket.write("220 test\r\n");
    socket.on("data", (chunk) => {
      for (const line of chunk.toString().split("\r\n").filter(Boolean)) {
        if (data) {
          received.push(line);
          if (line === ".") {
            data = false;
            socket.write("250 ok\r\n");
          }
          continue;
        }
        const [command] = line.split(" ");
        if (command === "EHLO") socket.write("250-test\r\n250 AUTH PLAIN\r\n");
        else if (command === "AUTH") socket.write(Buffer.from(line.split(" ")[2], "base64").toString().endsWith("richtig") ? "235 ok\r\n" : "535 5.7.8 falsches Passwort\r\n");
        else if (command === "MAIL") socket.write(line.includes("@firma.de") ? "250 ok\r\n" : "553 5.7.1 fremder Absender\r\n");
        else if (command === "DATA") {
          data = true;
          socket.write("354 weiter\r\n");
        } else if (command === "QUIT") socket.end("221 bis bald\r\n");
        else socket.write("250 ok\r\n");
      }
    });
  });
  const listening = new Promise<number>((resolve) => server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port)));
  afterAll(() => void server.close());
  const using = async (password: string, from = "termine@firma.de", testMail?: string) => {
    for (const [name, value] of Object.entries({ SMTP_HOST: "127.0.0.1", SMTP_PORT: String(await listening), SMTP_USER: "kim", SMTP_PASSWORD: password, MAIL_FROM: from })) vi.stubEnv(name, value);
    return (await check(testMail))["E-Mail"];
  };

  it("meldet sich wirklich an", async () => {
    expect(await using("richtig")).toMatchObject({ state: "ok", text: expect.stringContaining("--mail") });
    expect(received).toEqual([]);
    expect(await using("falsch")).toMatchObject({ state: "error", text: expect.stringMatching(/SMTP_PASSWORD.*falsches Passwort/) });
  });

  it("schickt auf Wunsch eine Test-Mail", async () => {
    expect(await using("richtig", "termine@firma.de", "kim@example.com")).toMatchObject({ state: "ok", text: expect.stringContaining("kim@example.com") });
    expect(received.join("\n")).toContain("Der Mailversand funktioniert");
    expect(await using("richtig", "termine@fremd.de", "kim@example.com")).toMatchObject({ state: "error", text: expect.stringMatching(/MAIL_FROM.*fremder Absender/) });
  });

  it("erklärt, wenn niemand antwortet", async () => {
    vi.stubEnv("SMTP_HOST", "127.0.0.1");
    vi.stubEnv("SMTP_PORT", "1");
    expect((await check())["E-Mail"]).toMatchObject({ state: "error", text: expect.stringContaining("587 oder 465") });
  });
});
