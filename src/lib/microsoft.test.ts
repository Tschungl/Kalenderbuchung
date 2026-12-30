import type { Account } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { decryptSecret } from "@/lib/security/crypto";
import { CalendarProblem } from "./calendarProblems";

const hasDb = !!process.env.DATABASE_URL;

describe.skipIf(!hasDb)("Outlook / Microsoft Graph", async () => {
  const { db } = await import("@/lib/db");
  const ms = await import("./microsoft");
  const suffix = Date.now().toString(36);
  const day = [new Date("2030-03-04T00:00:00Z"), new Date("2030-03-05T00:00:00Z")] as const;
  const from9to10 = { start: { dateTime: "2030-03-04T09:00:00.0000000" }, end: { dateTime: "2030-03-04T10:00:00.0000000" } };
  let account: Account;
  let calls: { url: string; init?: RequestInit }[] = [];

  /** Antworten auf bestimmte Adressen, alles andere ist ein Fehler im Test */
  function answer(routes: [match: string, reply: (init?: RequestInit) => Response][]) {
    calls = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, init });
        const route = routes.find(([match]) => url.includes(match));
        return route ? route[1](init) : new Response("unerwartet", { status: 500 });
      }),
    );
  }
  const events = (...value: object[]) => () => Response.json({ value });
  const newToken: [string, () => Response] = ["/oauth2/v2.0/token", () => Response.json({ access_token: "neu", refresh_token: "refresh-2", expires_in: 3600 })];
  const reload = async () => {
    account = await db.account.findFirstOrThrow({ where: { providerAccountId: `ms-${suffix}` } });
  };

  beforeAll(async () => {
    const expired = { access_token: "alt", refresh_token: "refresh-1", expires_at: Math.floor(Date.now() / 1000) - 10 };
    await db.user.create({
      data: { email: `ms-${suffix}@example.com`, accounts: { create: { type: "oidc", provider: "microsoft-entra-id", providerAccountId: `ms-${suffix}`, ...expired } } },
    });
    await reload();
  });
  beforeEach(reload);
  afterAll(async () => {
    vi.unstubAllGlobals();
    await db.user.delete({ where: { id: account.userId } });
  });

  it("erneuert ein abgelaufenes Token nur einmal, auch bei gleichzeitigen Abfragen", async () => {
    answer([
      newToken,
      [
        "/me/calendarView",
        events(
          { showAs: "busy", ...from9to10 },
          { showAs: "free", start: { dateTime: "2030-03-04T11:00:00.0000000" }, end: { dateTime: "2030-03-04T12:00:00.0000000" } },
          { showAs: "busy", isCancelled: true, start: { dateTime: "2030-03-04T13:00:00" }, end: { dateTime: "2030-03-04T14:00:00" } },
        ),
      ],
      ["/me/calendars/fam%3D/calendarView", events({ showAs: "tentative", start: { dateTime: "2030-03-04T15:00:00" }, end: { dateTime: "2030-03-04T16:00:00" } })],
    ]);
    const [busy] = await Promise.all([ms.getMicrosoftBusy(account, ["primary", "fam="], ...day), ms.getMicrosoftBusy(account, ["primary"], ...day)]);
    expect(busy).toEqual([
      { start: new Date("2030-03-04T09:00:00Z"), end: new Date("2030-03-04T10:00:00Z") },
      { start: new Date("2030-03-04T15:00:00Z"), end: new Date("2030-03-04T16:00:00Z") },
    ]);
    expect(calls.filter((c) => c.url.includes("/token"))).toHaveLength(1);
    const view = calls.find((c) => c.url.includes("calendarView"));
    expect((view?.init?.headers as Record<string, string>).Authorization).toBe("Bearer neu");

    await reload();
    expect(account.access_token).toMatch(/^enc1:/); // verschlüsselt gespeichert
    expect(decryptSecret(account.access_token)).toBe("neu");
    expect(decryptSecret(account.refresh_token)).toBe("refresh-2");
  });

  describe("wenn Outlook zu viele Anfragen abweist", () => {
    const throttled = (seconds: number) => new Response('{"error":{"code":"ApplicationThrottled"}}', { status: 429, headers: { "Retry-After": String(seconds) } });

    it("fragt ein Postfach nie öfter als viermal gleichzeitig, auch wenn viele Kunden da sind", async () => {
      let running = 0;
      let most = 0;
      calls = [];
      vi.stubGlobal("fetch", async (url: string) => {
        if (url.includes("/token")) return newToken[1]();
        most = Math.max(most, ++running);
        await new Promise((resolve) => setTimeout(resolve, 5));
        return --running >= 4 ? throttled(1) : Response.json({ value: [{ showAs: "busy", ...from9to10 }] });
      });
      const customers = Array.from({ length: 12 }, () => ms.getMicrosoftBusy(account, ["primary", "a", "b"], ...day));
      expect((await Promise.all(customers)).map((busy) => busy.length)).toEqual(Array(12).fill(3));
      expect(most).toBe(4);
    });

    it("wartet kurz und versucht es noch einmal, auch beim Eintragen", async () => {
      const event = { summary: "Test", start: day[0], end: day[1], timeZone: "UTC", attendees: [], withMeet: false, requestId: "ab12" };
      const replies = [() => throttled(0), () => Response.json({ id: "neu" })];
      answer([newToken, ["/me/events", () => replies.shift()!()]]);
      expect((await ms.createMicrosoftEvent(account, "primary", event)).eventId).toBe("neu");
      const views = [() => new Response("", { status: 503 }), events({ showAs: "busy", ...from9to10 })];
      answer([newToken, ["calendarView", () => views.shift()!()]]);
      expect(await ms.getMicrosoftBusy(account, ["primary"], ...day)).toHaveLength(1);
      // So lange wartet niemand auf eine Seite
      answer([newToken, ["calendarView", () => throttled(30)]]);
      await expect(ms.getMicrosoftBusy(account, ["primary"], ...day)).rejects.toThrow("429");
      expect(calls.filter((c) => c.url.includes("calendarView"))).toHaveLength(1);
    });
  });

  it("lässt beim Verschieben den alten Termin weg", async () => {
    answer([["calendarView", events({ iCalUId: "alt", showAs: "busy", ...from9to10 }, { iCalUId: "anderer", showAs: "busy", ...from9to10 })]]);
    const ignore = { start: day[0], end: day[1], eventId: null, uid: "alt" };
    expect(await ms.getMicrosoftBusy(account, ["primary"], ...day, ignore)).toHaveLength(1);
  });

  it("erkennt, wann nur neu verbinden oder neu auswählen hilft", async () => {
    const kind = (a: Account) => ms.getMicrosoftBusy(a, ["primary"], ...day).then(() => "ok", (err) => (err instanceof CalendarProblem ? err.kind : "Störung"));
    const expired = { ...account, expires_at: 1 };
    const token = (error: string) => () => Response.json({ error, error_description: error }, { status: 400 });
    answer([["/token", token("invalid_grant")]]);
    expect(await kind(expired)).toBe("access");
    answer([["/token", token("invalid_client")]]); // falsch eingerichteter Server
    expect(await kind(expired)).toBe("Störung");
    for (const [status, expected] of [[401, "access"], [403, "access"], [404, "calendar"], [429, "Störung"], [503, "Störung"]] as const) {
      // „Retry-After: 0“, sonst wartet der Test die echten Pausen zwischen den Versuchen ab
      answer([["calendarView", () => new Response("", { status, headers: { "Retry-After": "0" } })]]);
      expect(await kind(account)).toBe(expected);
    }
  }, 15_000); // wartet bei 429 und 503 die zufällig langen Pausen vor dem nächsten Versuch ab

  it("listet die Kalender auf, der Hauptkalender zuerst", async () => {
    answer([
      [
        "/me/calendars?",
        events(
          { id: "geb", name: "Geburtstage", canEdit: false, isDefaultCalendar: false },
          { id: "haupt", name: "Kalender", canEdit: true, isDefaultCalendar: true, owner: { address: "anna@firma.example" } },
        ),
      ],
    ]);
    expect(await ms.listMicrosoftCalendars(account)).toEqual({
      email: "anna@firma.example",
      calendars: [{ id: "primary", name: "Kalender", writable: true }, { id: "geb", name: "Geburtstage", writable: false }],
    });
  });

  it("legt Termine an und fällt ohne Teams auf normale Termine zurück", async () => {
    answer([
      ["/me/calendars/fam%3D/events", (init) => (JSON.parse(String(init?.body)).isOnlineMeeting ? new Response("Teams nicht verfügbar", { status: 400 }) : Response.json({ id: "evt-ms-1", onlineMeeting: null }))],
      ["/cancel", () => new Response(null, { status: 202 })],
    ]);
    const res = await ms.createMicrosoftEvent(account, "fam=", {
      summary: "Beratung",
      start: new Date("2030-03-04T09:00:00Z"),
      end: new Date("2030-03-04T09:30:00Z"),
      timeZone: "Europe/Berlin",
      attendees: [{ email: "kunde@example.com", displayName: "Kunde" }],
      withMeet: true,
      requestId: "r1",
    });
    expect(res).toEqual({ eventId: "evt-ms-1", meetUrl: null, uid: undefined });
    expect(calls).toHaveLength(2);
    expect(JSON.parse(String(calls[1].init?.body)).attendees[0].emailAddress.address).toBe("kunde@example.com");
    await ms.cancelMicrosoftEvent(account, "fam=", "evt-ms-1");
    expect(calls.at(-1)?.url).toContain("/me/calendars/fam%3D/events/evt-ms-1/cancel");
    await ms.cancelMicrosoftEvent(account, "primary", "evt-ms-1");
    expect(calls.at(-1)?.url).toContain("/me/events/evt-ms-1/cancel");
  });

  it("erkennt einen Kalender, der nur zum Lesen freigegeben ist", async () => {
    const event = { summary: "Test", start: day[0], end: day[1], timeZone: "UTC", attendees: [], withMeet: false, requestId: "ab12" };
    answer([newToken, ["", () => Response.json({ error: { code: "ErrorAccessDenied" } }, { status: 403 })]]);
    await expect(ms.createMicrosoftEvent(account, "team=", event)).rejects.toMatchObject({ kind: "write" });
    await expect(ms.getMicrosoftBusy(account, ["team="], ...day)).rejects.toMatchObject({ kind: "access" });
  });

  it("löscht einen Termin, der sich nicht absagen lässt, weil niemand eingeladen war", async () => {
    answer([newToken, ["/cancel", () => Response.json({ error: { code: "ErrorInvalidRequest" } }, { status: 400 })], ["/events/", () => new Response(null, { status: 204 })]]);
    await ms.cancelMicrosoftEvent(account, "primary", "evt-ohne-gast");
    expect(calls.filter((c) => c.url.includes("/events/")).map((c) => [c.init?.method, c.url.split("/v1.0")[1]])).toEqual([
      ["POST", "/me/events/evt-ohne-gast/cancel"],
      ["DELETE", "/me/events/evt-ohne-gast"],
    ]);
    // Schon gelöscht ist auch gut, alles andere kommt später noch einmal dran
    answer([newToken, ["/cancel", () => new Response(null, { status: 400 })], ["/events/", () => new Response(null, { status: 404 })]]);
    await ms.cancelMicrosoftEvent(account, "primary", "evt-ohne-gast");
    answer([newToken, ["/cancel", () => new Response(null, { status: 503 })]]);
    await expect(ms.cancelMicrosoftEvent(account, "primary", "evt-ohne-gast")).rejects.toMatchObject({ status: 503 });
  });

  it("versucht es noch einmal, wenn die Antwort ausbleibt, und findet verlorene Einträge wieder", async () => {
    const [start, end] = [new Date("2030-03-04T09:00:00Z"), new Date("2030-03-04T09:30:00Z")];
    const event = { summary: "Beratung", start, end, timeZone: "UTC", attendees: [], withMeet: false, requestId: "r2" };
    let tries = 0;
    answer([["/me/events", () => (++tries === 1 ? new Response("", { status: 504 }) : Response.json({ id: "evt-ms-2" }))]]);
    expect((await ms.createMicrosoftEvent(account, "primary", event)).eventId).toBe("evt-ms-2");
    expect(calls.map(({ init }) => JSON.parse(String(init?.body)).transactionId)).toEqual(["r2", "r2"]);

    answer([["/me/calendarView", events({ id: "anderer" }, { id: "evt-ms-2", transactionId: "r2" })]]);
    expect(await ms.findLostMicrosoftEvent(account, "primary", "r2", start, end)).toBe("evt-ms-2");
    expect(calls[0].url).toContain("startDateTime=2030-03-04T09%3A00%3A00.000Z&endDateTime=2030-03-04T09%3A30%3A00.000Z&$select=id,transactionId");
    expect(await ms.findLostMicrosoftEvent(account, "primary", "r3", start, end)).toBeNull();
  });

  it("sucht nach einem Absturz zuerst, ob der Eintrag schon steht", async () => {
    const event = { summary: "Beratung", start: new Date("2030-03-04T09:00:00Z"), end: new Date("2030-03-04T09:30:00Z"), timeZone: "UTC", attendees: [], withMeet: true, requestId: "r2", resumed: true };
    const found = () => Response.json({ id: "evt-ms-2", iCalUId: "uid", onlineMeeting: { joinUrl: "https://teams.example/1" } });
    answer([["/me/calendarView", events({ id: "evt-ms-2", transactionId: "r2" })], ["/me/events/evt-ms-2?", found]]);
    expect(await ms.createMicrosoftEvent(account, "primary", event)).toEqual({ eventId: "evt-ms-2", uid: "uid", meetUrl: "https://teams.example/1" });
    expect(calls.every(({ init }) => init?.method !== "POST")).toBe(true);

    // Sonst entsteht er jetzt
    answer([["/me/calendarView", events()], ["/me/events", () => Response.json({ id: "evt-ms-3" })]]);
    expect((await ms.createMicrosoftEvent(account, "primary", event)).eventId).toBe("evt-ms-3");
  });

  it("findet heraus, ob und wann ein Termin im Kalender steht", async () => {
    const find = (calendarId = "fam=") => ms.findMicrosoftEvent(account, calendarId, "e/1");
    const kind = () => find().then((found) => (found ? "da" : "gelöscht"), (err) => (err instanceof CalendarProblem ? err.kind : "Störung"));
    const missing = () => new Response("", { status: 404 });
    answer([["/me/calendars/fam%3D/events/e%2F1?", () => Response.json({ ...from9to10, lastModifiedDateTime: "2030-03-01T08:00:00Z", attendees: [{ emailAddress: { address: "kim@example.com" }, status: { response: "declined" } }, { emailAddress: { address: "gast@example.com" }, status: { response: "none" } }] })]]);
    expect(await find()).toEqual({ start: new Date("2030-03-04T09:00:00Z"), end: new Date("2030-03-04T10:00:00Z"), changedAt: new Date("2030-03-01T08:00:00Z"), declined: ["kim@example.com"] });
    answer([["/events/e%2F1?", () => Response.json({ ...from9to10, isAllDay: true })]]);
    expect(await find("primary")).toEqual({ start: null, end: null, changedAt: null, declined: [] });
    expect(calls[0].url).toContain("/me/events/e%2F1?");
    answer([["/events/", () => Response.json({ ...from9to10, isCancelled: true })]]);
    expect(await kind()).toBe("gelöscht");

    answer([["/events/", missing], ["/me/calendars/fam%3D?", () => Response.json({ id: "fam=" })]]);
    expect(await kind()).toBe("gelöscht");
    answer([["/events/", missing], ["/me/calendar?", () => Response.json({ id: "haupt" })]]);
    expect(await find("primary")).toBeNull();
    // Der ganze Kalender ist weg: Dann hat niemand diesen Termin gelöscht
    answer([["/events/", missing], ["/me/calendars/", missing]]);
    expect(await kind()).toBe("calendar");
    answer([["/events/", () => new Response("", { status: 503 })]]);
    expect(await kind()).toBe("Störung");
  });
});
