import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { EventPlace } from "./calendar";
import { connectionOf, countedCalendars, targetOf } from "./calendarAccounts";
import { CalendarProblem } from "./calendarProblems";

const hasDb = !!process.env.DATABASE_URL;
const google = vi.hoisted(() => ({ getGoogleBusy: vi.fn(), listGoogleCalendars: vi.fn(), cancelGoogleEvent: vi.fn(), createGoogleEvent: vi.fn(), revokeGoogleAccess: vi.fn() }));
const microsoft = vi.hoisted(() => ({ getMicrosoftBusy: vi.fn(), listMicrosoftCalendars: vi.fn(), createMicrosoftEvent: vi.fn(), cancelMicrosoftEvent: vi.fn(), findLostMicrosoftEvent: vi.fn() }));
const mail = vi.hoisted(() => ({ sendMail: vi.fn(async (..._args: string[]) => true) }));
vi.mock("@/lib/google", () => google);
vi.mock("@/lib/microsoft", () => microsoft);
vi.mock("@/lib/mail", async (orig) => ({ ...(await orig<typeof import("@/lib/mail")>()), ...mail }));

const [READ, WRITE] = ["https://www.googleapis.com/auth/calendar.readonly", "https://www.googleapis.com/auth/calendar.events"];
const account = (id: string, more = {}) => ({
  provider: "google",
  providerAccountId: id,
  createdAt: new Date("2026-01-01"),
  busyCalendars: ["primary"],
  scope: `openid ${READ} ${WRITE}`,
  problem: null as string | null,
  ...more,
});
const nothingChosen = { targetAccountId: null, targetCalendarId: "primary" };

describe("Auswahl der Konten", () => {
  const work = account("arbeit", { provider: "microsoft-entra-id" });
  const home = account("privat", { createdAt: new Date("2026-02-01"), busyCalendars: ["primary", "familie"] });

  it("trägt neue Termine beim zuerst verbundenen Konto ein, bis jemand etwas anderes wählt", () => {
    expect(targetOf(nothingChosen, [home, work])).toEqual({ account: work, calendarId: "primary" });
    expect(targetOf({ targetAccountId: "privat", targetCalendarId: "familie" }, [home, work])).toEqual({ account: home, calendarId: "familie" });
    // Das gewählte Konto ist weg: nicht mit dessen Kalender beim anderen Konto weitermachen
    expect(targetOf({ targetAccountId: "weg", targetCalendarId: "familie" }, [home, work])).toEqual({ account: work, calendarId: "primary" });
    // Konten aus der Zeit, als es nur eins gab, haben dasselbe Datum. Dann gilt wie damals Google.
    expect(targetOf(nothingChosen, [work, account("g")])?.account.providerAccountId).toBe("g");
    expect(targetOf(nothingChosen, [])).toBeNull();
  });

  it("zählt den Kalender für neue Termine immer mit und lässt reine Anmelde-Konten weg", () => {
    const loginOnly = account("login", { createdAt: new Date("2025-01-01"), busyCalendars: [] });
    expect(countedCalendars({ targetAccountId: "arbeit", targetCalendarId: "kunden" }, [loginOnly, work, home])).toEqual([
      { account: work, calendarIds: ["primary", "kunden"] },
      { account: home, calendarIds: ["primary", "familie"] },
    ]);
  });

  it("meldet, ob Kunden freie Zeiten sehen", () => {
    const state = (...accounts: ReturnType<typeof account>[]) => connectionOf({ ...nothingChosen, accounts }).state;
    expect(state(work, home)).toBe("ok");
    expect(state()).toBe("missing");
    expect(state(account("a", { scope: "openid email" }))).toBe("missing");
    expect(state(work, account("b", { problem: "access" }))).toBe("broken");
    // Ein reines Anmelde-Konto stört nicht
    expect(state(work, account("c", { busyCalendars: [], scope: "openid", problem: "access" }))).toBe("ok");
  });

  it("unterscheidet, ob die App lesen und ob sie eintragen darf", () => {
    const state = (...accounts: ReturnType<typeof account>[]) => connectionOf({ ...nothingChosen, accounts }).state;
    // Google fragt nach beidem mit eigenen Häkchen
    expect(state(account("a", { scope: `openid ${READ}` }))).toBe("readonly");
    expect(state(account("a", { scope: `${WRITE} openid` }))).toBe("missing");
    expect(state(account("a", { scope: `openid ${READ} https://www.googleapis.com/auth/userinfo.email ${WRITE}` }))).toBe("ok");
    expect(state(account("a", { scope: "https://www.googleapis.com/auth/calendar" }))).toBe("ok");
    expect(state(account("a", { scope: "https://graph.microsoft.com/Calendars.ReadWrite User.Read" }))).toBe("ok");
    expect(state(account("a", { scope: "Calendars.Read User.Read" }))).toBe("readonly");
    // Konten von früher haben keine Angabe
    expect(state(account("a", { scope: null }))).toBe("ok");
    // Wo keine neuen Termine hinkommen, reicht das Lesen
    expect(state(work, account("b", { createdAt: new Date("2026-02-01"), scope: READ, problem: "write" }))).toBe("ok");
    expect(state(account("a", { problem: "write" }))).toBe("readonly");
  });
});

describe.skipIf(!hasDb)("Mehrere Kalender pro Person", async () => {
  const { db } = await import("@/lib/db");
  const { calendarAccount, createFixture } = await import("@/test/fixtures");
  const { calendarOverview, cancelCalendarEvent, createCalendarEvent, getBusy } = await import("./calendar");
  const { reportBrokenCalendars } = await import("./calendarCheck");
  const { addAccount, disconnectAccount, rememberLogin, saveCalendarChoice } = await import("./calendarSettings");
  let f: Awaited<ReturnType<typeof createFixture>>;
  let userId = "";
  let first = "";
  const second = () => `google-zweit-${userId}`;
  const [from, to] = [new Date("2030-01-14T08:00:00Z"), new Date("2030-01-14T18:00:00Z")];
  const busy = (hour: number) => ({ start: new Date(Date.UTC(2030, 0, 14, hour)), end: new Date(Date.UTC(2030, 0, 14, hour + 1)) });
  const list = (...ids: string[]) => ({ email: "x@example.com", calendars: ids.map((id) => ({ id, name: id, writable: !id.startsWith("nur-lesen") })) });
  const load = (id: string) => db.account.findFirstOrThrow({ where: { userId, providerAccountId: id } });
  const target = () => db.user.findUniqueOrThrow({ where: { id: userId }, select: { targetAccountId: true, targetCalendarId: true } });
  const connect = async (more = {}) => {
    await db.account.create({ data: { ...calendarAccount(`zweit-${userId}`, more), userId } });
    await addAccount(userId, second());
  };

  beforeAll(async () => {
    f = await createFixture("kalender");
    userId = f.hosts[0].id;
    first = (await db.account.findFirstOrThrow({ where: { userId } })).providerAccountId;
  });
  afterAll(() => f.remove());
  beforeEach(async () => {
    for (const fn of [...Object.values(google), ...Object.values(microsoft)]) fn.mockReset();
    google.getGoogleBusy.mockResolvedValue([]);
    mail.sendMail.mockClear();
    await db.account.deleteMany({ where: { userId, providerAccountId: { not: first } } });
    await db.account.update({ where: { provider_providerAccountId: { provider: "google", providerAccountId: first } }, data: { busyCalendars: ["primary"], problem: null, problemSince: null, problemMailedAt: null, scope: `${READ} ${WRITE}` } });
    await db.user.update({ where: { id: userId }, data: nothingChosen });
  });

  it("führt die belegten Zeiten aller Konten zusammen", async () => {
    await connect({ busyCalendars: ["primary", "familie"] });
    google.getGoogleBusy.mockImplementation(async (a: { providerAccountId: string }) => (a.providerAccountId === first ? [busy(9)] : [busy(14)]));
    expect(await getBusy(userId, from, to)).toEqual([busy(9), busy(14)]);
    expect(google.getGoogleBusy.mock.calls.map(([a, ids]) => [a.providerAccountId, ids])).toEqual([[first, ["primary"]], [second(), ["primary", "familie"]]]);
  });

  it("bietet lieber keine Zeiten an, wenn ein Kalender ausfällt, und merkt sich nur echte Störungen", async () => {
    await connect();
    const failSecond = (err: Error) =>
      google.getGoogleBusy.mockImplementation(async (a: { providerAccountId: string }) => {
        if (a.providerAccountId === second()) throw err;
        return [];
      });
    failSecond(new Error("Zeitüberschreitung"));
    await expect(getBusy(userId, from, to)).rejects.toThrow("Zeitüberschreitung");
    expect((await load(second())).problem).toBeNull();
    failSecond(new CalendarProblem("access", "entzogen"));
    await expect(getBusy(userId, from, to)).rejects.toThrow("entzogen");
    expect(await load(second())).toMatchObject({ problem: "access", problemSince: expect.any(Date) });
    expect((await load(first)).problem).toBeNull();
    // Klappt es wieder, ist die Störung vergessen
    google.getGoogleBusy.mockResolvedValue([]);
    await getBusy(userId, from, to);
    expect(await load(second())).toMatchObject({ problem: null, problemSince: null });
  });

  it("zeigt in den Einstellungen den Stand von jetzt, nicht den gespeicherten", async () => {
    const problems = async () => (await calendarOverview(userId)).accounts.map((a) => a.problem);
    await db.account.updateMany({ where: { userId }, data: { problem: "access", problemSince: new Date() } });
    google.listGoogleCalendars.mockRejectedValueOnce(new CalendarProblem("access", "entzogen"));
    expect(await problems()).toEqual(["access"]);
    google.listGoogleCalendars.mockResolvedValue(list("primary", "team"));
    expect(await problems()).toEqual([null]);
    expect(await load(first)).toMatchObject({ problem: null, problemSince: null });
    // Der Kalender für neue Termine ist gelöscht
    await db.user.update({ where: { id: userId }, data: { targetCalendarId: "weg" } });
    expect(await problems()).toEqual(["calendar"]);
  });

  it("schreibt der Person bei einer Störung einmal, aber nicht sofort", async () => {
    google.getGoogleBusy.mockRejectedValue(new CalendarProblem("access", "entzogen"));
    await getBusy(userId, from, to).catch(() => {});
    const mails = () => mail.sendMail.mock.calls.filter(([address]) => address === f.hosts[0].email);
    const inMinutes = (n: number) => new Date(Date.now() + n * 60_000);
    await reportBrokenCalendars();
    expect(mails()).toHaveLength(0);
    await reportBrokenCalendars(inMinutes(6));
    await reportBrokenCalendars(inMinutes(7));
    await reportBrokenCalendars(inMinutes(3 * 24 * 60));
    expect(mails()).toHaveLength(1);
    expect(mails()[0][1]).toContain("Google Kalender ist nicht mehr lesbar");
    expect(mails()[0][2]).toContain("/dashboard/availability#kalender");
    // Eine neue Störung am selben Tag schreibt nicht noch einmal
    await db.account.updateMany({ where: { userId }, data: { problemSince: inMinutes(20) } });
    await reportBrokenCalendars(inMinutes(30));
    expect(mails()).toHaveLength(1);
  });

  it("lässt neue Termine beim bisherigen Konto, wenn ein weiteres dazukommt", async () => {
    await db.user.update({ where: { id: userId }, data: { targetCalendarId: "kunden" } });
    await connect();
    expect(await target()).toEqual({ targetAccountId: first, targetCalendarId: "kunden" });
    google.createGoogleEvent.mockResolvedValue({ eventId: "e1", meetUrl: null });
    const event = { summary: "Test", start: from, end: to, timeZone: "UTC", attendees: [], withMeet: false, requestId: "r" };
    expect(await createCalendarEvent(userId, event)).toMatchObject({ eventId: "e1", accountId: first, calendarId: "kunden", provider: "google" });
  });

  it("weiß, wo ein Eintrag stehen könnte, zu dem keine Antwort kam", async () => {
    const event = { summary: "Test", start: from, end: to, timeZone: "UTC", attendees: [], withMeet: false, requestId: "0a1b" };
    const failed = () => createCalendarEvent(userId, event).then(() => null, (err: { place?: EventPlace }) => err.place ?? null);
    google.createGoogleEvent.mockRejectedValueOnce(new Error("Zeitüberschreitung"));
    const place = (await failed())!;
    expect(place).toMatchObject({ userId, eventId: "0a1b", provider: "google", accountId: first, calendarId: "primary" });
    await cancelCalendarEvent(place);
    expect(google.cancelGoogleEvent.mock.calls.at(-1)?.slice(1)).toEqual(["primary", "0a1b", false]);
    // Bei einer klaren Ablehnung gibt es keinen
    google.createGoogleEvent.mockRejectedValueOnce(Object.assign(new Error("invalid"), { status: 400 }));
    expect(await failed()).toBeNull();
    google.createGoogleEvent.mockRejectedValueOnce(new CalendarProblem("access", "entzogen"));
    expect(await failed()).toBeNull();

    // Outlook vergibt die Kennung selbst, dort muss man danach suchen
    await connect({ provider: "microsoft-entra-id" });
    await db.user.update({ where: { id: userId }, data: { targetAccountId: second(), targetCalendarId: "primary" } });
    microsoft.createMicrosoftEvent.mockRejectedValueOnce(new Error("Zeitüberschreitung"));
    const outlook = (await failed())!;
    expect(outlook).toMatchObject({ eventId: "0a1b", provider: "microsoft", accountId: second(), lost: { from: from.toISOString(), to: to.toISOString() } });
    microsoft.findLostMicrosoftEvent.mockResolvedValueOnce(null).mockResolvedValueOnce("AAMk=");
    await cancelCalendarEvent(outlook);
    expect(microsoft.cancelMicrosoftEvent).not.toHaveBeenCalled();
    await cancelCalendarEvent(outlook);
    expect(microsoft.cancelMicrosoftEvent.mock.calls.at(-1)?.slice(1)).toEqual(["primary", "AAMk="]);
    expect(microsoft.findLostMicrosoftEvent.mock.calls.at(-1)?.slice(1)).toEqual(["primary", "0a1b", from, to]);
  });

  it("kommt damit zurecht, wenn bei einem Konto der Kalender nicht erlaubt wurde", async () => {
    // Weiteres Konto ohne Erlaubnis: Es zählt nicht, sonst gäbe es gar keine freien Zeiten mehr
    await connect({ scope: "openid email" });
    expect((await load(second())).busyCalendars).toEqual([]);
    expect(await getBusy(userId, from, to)).toEqual([]);
    expect(google.getGoogleBusy).toHaveBeenCalledTimes(1);
    // Mit Erlaubnis noch einmal verbunden: jetzt zählt es
    await rememberLogin({ provider: "google", providerAccountId: second(), refresh_token: "neu", scope: calendarAccount("").scope }, "privat@example.com");
    expect(await load(second())).toMatchObject({ busyCalendars: ["primary"], email: "privat@example.com" });

    // Umgekehrt: Das erste Konto diente nur zum Anmelden, das neue übernimmt
    await db.account.deleteMany({ where: { userId, providerAccountId: second() } });
    await db.account.updateMany({ where: { userId }, data: { scope: "openid email" } });
    await db.user.update({ where: { id: userId }, data: nothingChosen });
    await connect();
    expect((await load(first)).busyCalendars).toEqual([]);
    expect(await target()).toEqual({ targetAccountId: second(), targetCalendarId: "primary" });
  });

  it("bietet keine Zeiten an, wo jede Buchung beim Eintragen scheitern würde, und sagt der Person Bescheid", async () => {
    const event = { summary: "Test", start: from, end: to, timeZone: "UTC", attendees: [], withMeet: false, requestId: "0a1b" };
    google.createGoogleEvent.mockRejectedValue(new CalendarProblem("write", "nur zum Lesen freigegeben"));
    await db.user.update({ where: { id: userId }, data: { targetCalendarId: "team" } });
    expect(await getBusy(userId, from, to)).toEqual([]);
    // Lesen klappt, das Eintragen nicht. Danach soll es kein zweiter Kunde versuchen.
    await expect(createCalendarEvent(userId, event)).rejects.toThrow("nur zum Lesen");
    await expect(getBusy(userId, from, to)).rejects.toMatchObject({ kind: "write" });
    expect(await load(first)).toMatchObject({ problem: "write", problemSince: expect.any(Date) });
    await reportBrokenCalendars(new Date(Date.now() + 6 * 60_000));
    const [, subject, text] = mail.sendMail.mock.calls.find(([address]) => address === f.hosts[0].email)!;
    expect(subject).toBe("Bitte prüfen: In deinen Google Kalender lässt sich nichts eintragen");
    expect(text).toContain("alle Häkchen");

    // Der Kalender ist wieder beschreibbar: Es genügt, die Seite zu öffnen
    google.listGoogleCalendars.mockResolvedValueOnce({ email: null, calendars: [{ id: "primary", name: "a", writable: true }, { id: "team", name: "b", writable: false }] });
    expect((await calendarOverview(userId)).accounts[0].problem).toBe("write");
    google.listGoogleCalendars.mockResolvedValue(list("primary", "team"));
    expect((await calendarOverview(userId)).accounts[0].problem).toBeNull();
    expect(await getBusy(userId, from, to)).toEqual([]);
    // Oder ein anderer Kalender übernimmt
    await createCalendarEvent(userId, event).catch(() => {});
    await saveCalendarChoice(userId, { busy: { [first]: ["primary"] }, target: { accountId: first, calendarId: "primary" } });
    expect(await getBusy(userId, from, to)).toEqual([]);
    expect((await load(first)).problem).toBeNull();
  });

  it("kommt damit zurecht, wenn bei Google nur das Häkchen zum Lesen gesetzt wurde", async () => {
    await db.account.updateMany({ where: { userId }, data: { scope: `openid ${READ}` } });
    await expect(getBusy(userId, from, to)).rejects.toMatchObject({ kind: "write" });
    expect(google.getGoogleBusy).not.toHaveBeenCalled();
    google.listGoogleCalendars.mockResolvedValue(list("primary", "team"));
    const { accounts } = await calendarOverview(userId);
    expect(accounts[0]).toMatchObject({ problem: "write", calendars: [{ writable: false }, { writable: false }] });
    // Ein weiteres Konto mit beiden Häkchen übernimmt die neuen Termine, das erste zählt weiter als belegt
    await connect();
    expect(await target()).toEqual({ targetAccountId: second(), targetCalendarId: "primary" });
    google.getGoogleBusy.mockImplementation(async (a: { providerAccountId: string }) => (a.providerAccountId === first ? [busy(9)] : []));
    expect(await getBusy(userId, from, to)).toEqual([busy(9)]);
    // Oder die Person verbindet das erste neu und setzt beide
    await db.account.deleteMany({ where: { userId, providerAccountId: second() } });
    await db.user.update({ where: { id: userId }, data: nothingChosen });
    await rememberLogin({ provider: "google", providerAccountId: first, refresh_token: "neu", scope: `${READ} ${WRITE}` });
    expect(await getBusy(userId, from, to)).toEqual([busy(9)]);
    expect(await load(first)).toMatchObject({ problem: null, busyCalendars: ["primary"] });
  });

  it("speichert nur Kalender, die es gibt, und nur beschreibbare für neue Termine", async () => {
    await connect();
    google.listGoogleCalendars.mockImplementation(async (a: { providerAccountId: string }) => {
      if (a.providerAccountId === second()) throw new Error("gerade gestört");
      return list("primary", "team", "nur-lesen");
    });
    const save = (calendarId: string, busyIds: string[]) => saveCalendarChoice(userId, { busy: { [first]: busyIds, [second()]: [], fremd: ["x"] }, target: { accountId: first, calendarId } });
    await expect(save("nur-lesen", ["primary"])).rejects.toThrow("keine Termine eintragen");
    await expect(save("erfunden", ["primary"])).rejects.toThrow("keine Termine eintragen");
    await save("team", ["nur-lesen", "erfunden", "nur-lesen"]);
    expect((await load(first)).busyCalendars).toEqual(["nur-lesen"]);
    expect(await target()).toEqual({ targetAccountId: first, targetCalendarId: "team" });
    // Die Liste war nicht zu laden, also bleibt dort alles beim Alten
    expect((await load(second())).busyCalendars).toEqual(["primary"]);
    // Zur Prüfung wird gleich einmal gelesen, auch der Kalender für neue Termine
    expect(google.getGoogleBusy.mock.calls.map(([, ids]) => ids)).toContainEqual(["nur-lesen", "team"]);
  });

  it("trennt ein Konto, aber nie das letzte", async () => {
    await expect(disconnectAccount(userId, first)).rejects.toThrow("meldest du dich an");
    await connect();
    await db.user.update({ where: { id: userId }, data: { targetAccountId: second(), targetCalendarId: "familie" } });
    google.revokeGoogleAccess.mockRejectedValue(new Error("Google nicht erreichbar"));
    await disconnectAccount(userId, second());
    expect(await db.account.count({ where: { userId } })).toBe(1);
    expect(await target()).toEqual(nothingChosen);
    expect(google.revokeGoogleAccess).toHaveBeenCalledTimes(1);
    // Termine im getrennten Kalender lassen sich nicht mehr löschen, auch nicht versehentlich beim anderen Konto
    await expect(cancelCalendarEvent({ userId, eventId: "e", provider: "google", accountId: second() })).rejects.toThrow("nicht mehr verbunden");
    expect(google.cancelGoogleEvent).not.toHaveBeenCalled();
    // Ohne Angabe (ältere Buchungen) gilt das zuerst verbundene Konto
    await cancelCalendarEvent({ userId, eventId: "e", provider: "google" });
    expect(google.cancelGoogleEvent).toHaveBeenCalledWith(expect.objectContaining({ providerAccountId: first }), "primary", "e", false);
  });
});
