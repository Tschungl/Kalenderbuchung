import { AsyncLocalStorage } from "async_hooks";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { CreatedEvent, EventChange, EventTime, NewEvent } from "./google";
import type { IgnoredEvent } from "./ignoredEvent";

/**
 * Belastungsprobe: Viele Kunden und Gastgeber buchen, verschieben, übergeben, bestätigen und sagen ab, alles zur selben
 * Zeit und auf wenigen Uhrzeiten. Der Kalender ist langsam und fällt ab und zu aus, und manche Buchung bricht mittendrin
 * ab, als wäre die App abgestürzt. Am Ende darf niemand doppelt belegt und kein Kurs überfüllt sein, und in den Kalendern
 * steht genau das, was gebucht ist.
 *
 * Länger und mit anderen Zufallszahlen: STRESS_STEPS=3000 STRESS_SEED=7 npx vitest run src/lib/stress.test.ts
 */
const STEPS = Number(process.env.STRESS_STEPS) || 260;
const SEED = Number(process.env.STRESS_SEED) || 1;
const AT_ONCE = 14;

let seed = SEED * 7919;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)];

type Account = { userId: string };
type Entry = { owner: string; people: string[]; summary: string; start: Date; end: Date; changedAt: Date };
const calendar = new Map<string, Entry>();
/** So oft schlägt ein Aufruf beim Kalender fehl. Bei der Hälfte davon kam er an, nur die Antwort ging verloren. */
let failures = 0.06;
/** Vorgänge, bei denen die App abstürzt, während sie auf den Kalender wartet: Sie enden nie */
const doomed = new AsyncLocalStorage<boolean>();
async function answer<T>(work: () => T): Promise<T> {
  // Meistens schnell, manchmal zäh: So kommt dem einen Vorgang alles Mögliche dazwischen
  await new Promise((resolve) => setTimeout(resolve, random() * (random() < 0.1 ? 90 : 10)));
  const luck = random();
  if (luck < failures / 2) throw new Error("Kalender nicht erreichbar");
  const result = work();
  if (luck < failures) throw new Error("Antwort des Kalenders verloren");
  return result;
}
const addresses = new Map<string, string>();
const google = vi.hoisted(() => ({ getGoogleBusy: vi.fn(), createGoogleEvent: vi.fn(), updateGoogleEvent: vi.fn(), findGoogleEvent: vi.fn(), cancelGoogleEvent: vi.fn() }));
google.getGoogleBusy.mockImplementation(({ userId }: Account, _ids: string[], from: Date, to: Date, ignore?: IgnoredEvent) =>
  answer(() =>
    [...calendar].flatMap(([id, e]) =>
      (e.owner === userId || e.people.includes(addresses.get(userId)!)) && e.start < to && e.end > from && id !== ignore?.eventId && `uid-${id}` !== ignore?.uid ? [{ start: e.start, end: e.end }] : [],
    ),
  ),
);
google.createGoogleEvent.mockImplementation(async ({ userId }: Account, _id: string, { summary, start, end, attendees, requestId: id }: NewEvent) => {
  const created = answer((): CreatedEvent => {
    calendar.set(id, { owner: userId, people: attendees.map((a) => a.email), summary, start, end, changedAt: new Date() });
    return { eventId: id, uid: `uid-${id}`, meetUrl: `https://meet.example/${id}` };
  });
  if (!doomed.getStore()) return created;
  await created.catch(() => {});
  return new Promise<never>(() => {});
});
google.updateGoogleEvent.mockImplementation((_account: Account, _id: string, eventId: string, { summary, time }: EventChange) =>
  answer(() => {
    const entry = calendar.get(eventId);
    if (entry) Object.assign(entry, summary && { summary }, time && { start: time.start, end: time.end, changedAt: new Date() });
    return !!entry;
  }),
);
google.findGoogleEvent.mockImplementation((_account: Account, _id: string, eventId: string) => answer((): EventTime | null => calendar.get(eventId) ?? null));
google.cancelGoogleEvent.mockImplementation((_account: Account, _id: string, eventId: string) => answer(() => void calendar.delete(eventId)));
vi.mock("@/lib/google", () => google);
vi.mock("@/lib/mail", async (orig) => ({ ...(await orig<typeof import("@/lib/mail")>()), sendMail: vi.fn(async () => true) }));
vi.mock("@/auth", () => ({ auth: vi.fn(async () => null) }));

describe.skipIf(!process.env.DATABASE_URL)("Belastungsprobe", async () => {
  const { db } = await import("@/lib/db");
  const { settle } = await import("./absence");
  const { cancelBooking, createBooking, rescheduleBooking } = await import("./booking");
  const { BOOKING_DETAILS, findAppointment } = await import("./bookingEffects");
  const { syncCalendars } = await import("./calendarSync");
  const { moveBooking } = await import("./entry");
  const { UserError } = await import("./formAction");
  const { cancelGroup } = await import("./groupActions");
  const { handOver } = await import("./handover");
  const { runDueJobs } = await import("./jobs");
  const { confirmRequest, declineRequest } = await import("./requests");
  const { atAnyTime, loadEventTypeById } = await import("./slots");
  const { createFixture, inDays } = await import("@/test/fixtures");
  let f: Awaited<ReturnType<typeof createFixture>>;
  let typeIds: string[];

  /** Nur wenige Uhrzeiten, damit sich alle in die Quere kommen */
  const TIMES = [3, 4, 5].flatMap((day) => ["09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "12:00", "12:30"].map((time) => inDays(day, time)));
  let customers = 0;
  const customer = () => {
    const n = ++customers;
    return { name: `Kunde ${n}`, email: `kunde${n}@example.com`, timeZone: "UTC", guests: random() < 0.2 ? [`gast${n}@example.com`] : [], start: pick(TIMES) };
  };
  const by = () => {
    const { id, name, email } = pick(f.hosts);
    return { userId: id, name: name!, email: email! };
  };
  const any = async (status: "CONFIRMED" | "PENDING", inGroup?: boolean) =>
    pick(await db.booking.findMany({ where: { organizationId: f.org.id, status, ...(inGroup && { groupId: { not: null } }) }, include: BOOKING_DETAILS, orderBy: { id: "asc" } }));

  /** Was passieren kann und wie oft */
  const ACTIONS: Record<string, [number, () => Promise<unknown>]> = {
    "Kunde bucht": [34, async () => createBooking((await loadEventTypeById(pick(typeIds)))!, customer())],
    "Team trägt ein": [8, async () => createBooking(atAnyTime((await loadEventTypeById(pick(typeIds), { forTeam: true }))!), customer(), { approved: true, enteredBy: by() })],
    "Kunde verschiebt": [12, async () => rescheduleBooking((await any(random() < 0.8 ? "CONFIRMED" : "PENDING"))?.manageToken ?? "", pick(TIMES))],
    "Team verschiebt": [8, async () => {
      const booking = await any("CONFIRMED");
      if (booking) await moveBooking({ booking, whole: !!booking.groupId && random() < 0.7 }, new Date(pick(TIMES).getTime() + 15 * 60_000).toISOString(), by());
    }],
    "Kunde sagt ab": [9, async () => cancelBooking((await any("CONFIRMED"))?.manageToken ?? "")],
    "Team sagt ab": [4, async () => cancelBooking((await any("CONFIRMED"))?.manageToken ?? "", { by: by() })],
    "Kurs fällt aus": [2, async () => {
      const booking = await any("CONFIRMED", true);
      if (booking) await cancelGroup(booking, { by: by() });
    }],
    "Zusage": [9, async () => {
      const request = await any("PENDING");
      if (request) await confirmRequest(request, by());
    }],
    "Ablehnung": [3, async () => {
      const request = await any("PENDING");
      if (request) await declineRequest(request, { closedBy: "HOST", by: by() });
    }],
    "Übergabe": [14, async () => {
      const booking = await any("CONFIRMED");
      const found = booking && (await findAppointment(f.org.id, booking.groupId ?? booking.id));
      if (found) await handOver(found.booking, pick(f.hosts).id, by());
    }],
    "Krankheit": [1, async () => {
      const person = pick(f.hosts);
      const theirs = await db.booking.findMany({ where: { organizationId: f.org.id, hostId: person.id, status: "CONFIRMED" }, take: 3 });
      await settle(f.org.id, person, theirs.map((b) => ({ key: b.groupId ?? b.id, to: random() < 0.6 ? pick(f.hosts).id : "absagen" })), { by: by(), timeZone: "UTC" });
    }],
    // Der Abgleich tut so, als wären zehn Minuten vergangen: Er darf nichts ändern, was die App gerade selbst tut
    "Abgleich": [4, () => syncCalendars({ organizationId: f.org.id, now: new Date(Date.now() + 10 * 60_000) })],
  };
  /** So oft stürzt dabei die App ab. Verschieben gehört nicht dazu, denn darauf wartet hier im selben Prozess noch jemand. */
  const CRASHES = 0.08;
  const crashing = ["Kunde bucht", "Team trägt ein", "Zusage"];
  const lots = Object.keys(ACTIONS).flatMap((name) => Array<string>(ACTIONS[name][0]).fill(name));

  beforeAll(async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    f = await createFixture("belastung", 4);
    for (const h of f.hosts) addresses.set(h.id, h.email!);
    const [, ben, cem, dana] = f.hosts;
    const only = (...people: typeof f.hosts) => ({ hosts: { create: people.map((h) => ({ userId: h.id })) } });
    const types = [
      await f.eventType({ title: "Einzeln", bufferAfterMin: 15 }),
      await f.eventType({ title: "Zusammen", mode: "COLLECTIVE", durationMin: 45, ...only(ben, cem) }),
      await f.eventType({ title: "Reihum", mode: "ROUND_ROBIN", ...only(ben, cem, dana) }),
      await f.eventType({ title: "Kurs", seats: 4, durationMin: 60, ...only(cem) }),
      await f.eventType({ title: "Kurs reihum", seats: 3, mode: "ROUND_ROBIN", ...only(cem, dana) }),
      await f.eventType({ title: "Anfrage", requiresConfirmation: true, ...only(dana) }),
    ];
    typeIds = types.map((t) => t.id);
  });
  afterAll(() => f.remove());

  it(`${STEPS} zufällige Vorgänge gleichzeitig hinterlassen keinen Widerspruch`, { timeout: 60_000 + STEPS * 60 }, async () => {
    const problems: string[] = [];
    const count: Record<string, number> = {};
    let left = STEPS;
    const lane = async () => {
      while (left-- > 0) {
        const name = pick(lots);
        if (crashing.includes(name) && random() < CRASHES) {
          doomed.run(true, () => void ACTIONS[name][1]().catch(() => {}));
          count["Absturz"] = (count["Absturz"] ?? 0) + 1;
          continue;
        }
        try {
          await ACTIONS[name][1]();
          count[name] = (count[name] ?? 0) + 1;
        } catch (err) {
          if (!(err instanceof UserError)) problems.push(`${name}: ${err instanceof Error ? err.message : err}`);
        }
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, lane));

    // Nacharbeiten erledigen, jetzt antwortet der Kalender zuverlässig
    failures = 0;
    for (let i = 0; i < 20 && (await db.job.count({ where: { organizationId: f.org.id } })); i++) {
      await db.job.updateMany({ where: { organizationId: f.org.id }, data: { runAt: new Date(0), failedAt: null } });
      await runDueJobs(f.org.id);
    }
    if (process.env.STRESS_STEPS) console.info(count, "blockiert:", vi.mocked(console.warn).mock.calls.filter(([text]) => String(text).startsWith("[datenbank]")).length);
    expect(problems).toEqual([]);
    expect(await db.job.count({ where: { organizationId: f.org.id } })).toBe(0);

    const bookings = await db.booking.findMany({ where: { organizationId: f.org.id }, include: { attendees: true, eventType: true }, orderBy: [{ startTime: "asc" }, { id: "asc" }] });
    const open = bookings.filter((b) => b.status === "CONFIRMED" || b.status === "PENDING");
    expect(open.length).toBeGreaterThan(2);
    const title = (b: (typeof open)[number]) => `${b.eventType.title} ${b.id} ${b.status} ${b.startTime.toISOString()} bei ${b.hostId}`;

    // Niemand ist doppelt belegt. Nur die Anfrage, einen Termin zu verschieben, darf mit ihm selbst zusammenfallen.
    const wrong: string[] = [];
    for (const [i, a] of open.entries())
      for (const b of open.slice(i + 1)) {
        const together = a.groupId && a.groupId === b.groupId;
        const same = a.rescheduledFromId === b.id || b.rescheduledFromId === a.id;
        const shared = [a.hostId, ...a.coHostIds].some((id) => [b.hostId, ...b.coHostIds].includes(id));
        if (!together && !same && shared && a.startTime < b.endTime && b.startTime < a.endTime) wrong.push(`Doppelt: ${title(a)} und ${title(b)}`);
      }

    // Kurse sind nicht überfüllt, und alle Teilnehmer haben dieselbe Zeit, dieselbe Person und denselben Eintrag
    const groups = Map.groupBy(open.filter((b) => b.groupId), (b) => b.groupId!);
    for (const members of groups.values()) {
      const [first] = members;
      const people = members.reduce((sum, b) => sum + b.attendees.length, 0);
      if (people > first.eventType.seats) wrong.push(`Überfüllt mit ${people}: ${title(first)}`);
      for (const b of members)
        if (b.hostId !== first.hostId || b.startTime.getTime() !== first.startTime.getTime() || b.googleEventId !== first.googleEventId) wrong.push(`Uneinig: ${title(first)} und ${title(b)}`);
      const shown = calendar.get(first.googleEventId ?? "")?.summary;
      if (shown !== `${first.eventType.title} (${people} von ${first.eventType.seats})`) wrong.push(`Titel „${shown}“ statt ${people}: ${title(first)}`);
    }

    // Jeder feste Termin steht genau einmal im Kalender, zur richtigen Zeit und bei der richtigen Person. Mehr steht dort nicht.
    const entries = new Map(calendar);
    for (const b of open.filter((b) => b.status === "CONFIRMED")) {
      const entry = calendar.get(b.googleEventId ?? "");
      if (!entry) wrong.push(`Fehlt im Kalender: ${title(b)}`);
      else if (entry.owner !== b.hostId || entry.start.getTime() !== b.startTime.getTime() || entry.end.getTime() !== b.endTime.getTime()) wrong.push(`Falsch im Kalender (${entry.start.toISOString()} bei ${entry.owner}): ${title(b)}`);
      entries.delete(b.googleEventId ?? "");
      if (b.calendarGoneAt) wrong.push(`Gilt als gelöscht: ${title(b)}`);
      if (b.coHostIds.length && b.eventType.mode !== "COLLECTIVE") wrong.push(`Übergabe hängt: ${title(b)}`);
    }
    for (const [id, e] of entries) wrong.push(`Übrig im Kalender: ${id} ${e.summary} ${e.start.toISOString()} bei ${e.owner}, Buchung ${bookings.filter((b) => b.googleEventId === id).map(title).join(" ") || "unbekannt"}`);
    // Aus jedem Termin wird höchstens ein neuer
    const successors = Map.groupBy(bookings.filter((b) => b.rescheduledFromId && b.status !== "DECLINED"), (b) => b.rescheduledFromId!);
    for (const [id, next] of successors) if (next.filter((b) => b.status !== "CANCELLED" || b.googleEventId).length > 1) wrong.push(`Mehrfach verschoben: ${id} zu ${next.map(title).join(", ")}`);
    expect(wrong).toEqual([]);
  });
});
