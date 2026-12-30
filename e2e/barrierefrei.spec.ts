import { AxeBuilder } from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { ALWAYS, inDays } from "@/test/fixtures";
import { db } from "@/lib/db";
import { QUESTION_KINDS, hasOptions, type QuestionKind } from "@/lib/questionKinds";
import { chooseDay, chooseTime, expect, fillContact, test, type World } from "./support/world";

const ALL_RULES = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

/** Eingeblendete Teile haben erst am Ende ihre volle Farbe. Dauerhafte Bewegungen (Platzhalter beim Laden) laufen weiter. */
const settled = (page: Page) =>
  page.evaluate(async () => {
    const ending = document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity);
    await Promise.allSettled(ending.map((a) => a.finished));
  });

/** Texte und Karten, die näher als 8 Pixel am linken oder rechten Rand kleben. Was sich seitlich schieben lässt, darf das. */
const atTheEdge = (page: Page) =>
  page.evaluate(() => {
    const scrolls = (el: Element | null): boolean => !!el && (/auto|scroll/.test(getComputedStyle(el).overflowX) || scrolls(el.parentElement));
    const range = document.createRange();
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, (node) =>
      node.textContent!.trim() && node.parentElement!.checkVisibility() && !scrolls(node.parentElement) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP);
    const found: string[] = [];
    while (texts.nextNode()) {
      range.selectNodeContents(texts.currentNode);
      // Nur für Screenreader gedachte Texte sind einen Pixel groß
      if (texts.currentNode.parentElement!.getBoundingClientRect().width <= 1) continue;
      const box = range.getBoundingClientRect();
      if (box.width && (box.left < 8 || box.right > document.documentElement.clientWidth - 8)) found.push(texts.currentNode.textContent!.trim().slice(0, 60));
    }
    for (const card of document.querySelectorAll(".app .card")) if (card.checkVisibility() && !scrolls(card.parentElement) && card.getBoundingClientRect().left < 8) found.push("Karte");
    return found.slice(0, 5);
  });

/**
 * Leisten am unteren Rand verdecken je nach Höhe des Fensters einen Teil von etwas, das sich hervorscrollen lässt.
 * Für axe wäre es dann zu klein. Deshalb stehen sie während der Prüfung dort, wo sie auf der Seite hingehören.
 */
const barsInFlow = (page: Page, yes: boolean) =>
  page.evaluate((yes) => {
    for (const bar of document.querySelectorAll<HTMLElement>(".tab-bar, .save-bar")) bar.style.position = yes ? "static" : "";
  }, yes);

/** Prüft die Seite nach WCAG 2.2 AA und darauf, dass nichts seitlich übersteht oder am Rand klebt. */
async function check(page: Page, name: string, onlyColors = false) {
  await settled(page);
  await barsInFlow(page, true);
  const axe = new AxeBuilder({ page });
  const { violations } = await (onlyColors ? axe.withRules(["color-contrast"]) : axe.withTags(ALL_RULES)).analyze();
  await barsInFlow(page, false);
  const found = violations.map((v) => `${v.id}: ${v.help}\n    ${v.nodes.slice(0, 3).map((n) => n.html.slice(0, 160)).join("\n    ")}`);
  expect.soft(found, `${name}: Barrierefreiheit`).toEqual([]);
  const tooWide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect.soft(tooWide, `${name}: seitlich scrollbar`).toBeLessThanOrEqual(0);
  expect.soft(await atTheEdge(page), `${name}: klebt am Rand`).toEqual([]);
}

/** Was beim Durchgehen mit der Tabulatortaste ganz hinter einer Leiste verschwindet. axe prüft das nicht (WCAG 2.4.11). */
async function hiddenFocus(page: Page) {
  const hidden: string[] = [];
  for (let stop = 1; stop < 300; stop++) {
    await page.keyboard.press("Tab");
    const found = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return "Ende";
      const { left, top, width, height } = el.getBoundingClientRect();
      if (!width || el.closest(".tab-bar, .save-bar")) return null;
      const covered = [0.1, 0.5, 0.9].every((x) => [0.15, 0.5, 0.85].every((y) => document.elementFromPoint(left + width * x, top + height * y)?.closest(".tab-bar, .save-bar")));
      return covered ? `${el.tagName} ${el.getAttribute("name") ?? el.textContent!.trim().slice(0, 40)}` : null;
    });
    if (found === "Ende") return { stops: stop, hidden };
    if (found) hidden.push(found);
  }
  throw new Error("Die Tabulatortaste kommt auf dieser Seite nicht ans Ende.");
}

/** Alle Arten von Fragen */
const QUESTIONS = Object.keys(QUESTION_KINDS).map((kind, i) => ({
  id: kind, text: `Frage zu ${kind}`, kind, required: i % 2 === 0, options: hasOptions(kind as QuestionKind) ? ["Erstens", "Zweitens"] : [],
}));

async function fill(world: World) {
  const type = await world.eventType({
    title: "Beratung", description: "Wir besprechen Ihr Anliegen.", maxGuests: 2, changeNoticeMin: 1440, maxPerDay: 20, mode: "ROUND_ROBIN", hostChoice: true,
    moreDurations: [15, 60], hours: { enabled: true, beyond: true, weekly: ALWAYS }, bookableFrom: "2026-01-01", bookableUntil: "2099-12-31",
    intake: { enabled: true, mode: "form", questions: QUESTIONS },
  });
  await world.eventType({ title: "Teamgespräch", mode: "COLLECTIVE" });
  await world.eventType({ title: "Herbstaktion", bookableFrom: "2026-10-01", bookableUntil: "2026-11-30" });
  // Zwei Wochen lang derselbe Termin, als Serie eingetragen
  const [booking] = await Promise.all(
    [3, 10].map((days) =>
      db.booking.create({
        data: {
          organizationId: world.org.id,
          eventTypeId: type.id,
          hostId: world.hosts[0].id,
          seriesId: `serie-${world.org.slug}`,
          startTime: inDays(days, "10:00"),
          endTime: inDays(days, "10:30"),
          meetingUrl: "https://meet.google.com/abc-defg-hij",
          notes: "Fragen zum Umbau",
          attendees: { create: { name: "Erika Beispiel", email: world.address("erika") } },
        },
      }),
    ),
  );
  const request = await db.booking.create({
    data: {
      organizationId: world.org.id,
      eventTypeId: type.id,
      hostId: world.hosts[0].id,
      status: "PENDING",
      approvalToken: `antwort-${world.org.slug}`,
      startTime: inDays(4, "10:00"),
      endTime: inDays(4, "10:30"),
      intakeAnswers: [{ questionId: "ziel", question: "Was ist das Ziel?", answer: "Neue Webseite" }],
      attendees: { create: { name: "Paul Muster", email: world.address("paul") } },
    },
  });
  const course = await world.eventType({ title: "Yogakurs", seats: 10 });
  const groupId = `kurs-${world.org.slug}`;
  for (const [i, name] of ["Miriam", "Jonas", "Nele"].entries()) {
    await db.booking.create({
      data: {
        organizationId: world.org.id, eventTypeId: course.id, hostId: world.hosts[0].id, groupId, startTime: inDays(5, "10:00"), endTime: inDays(5, "10:30"),
        status: i === 2 ? "CANCELLED" : "CONFIRMED", notes: "Zum ersten Mal dabei", meetingUrl: "https://meet.google.com/abc-defg-hij",
        attendees: { create: { name, email: world.address(name.toLowerCase()), phone: "030 5550123" } },
      },
    });
  }
  const says = (role: string, text: string) => ({ role, text, at: inDays(-1, "09:30").toISOString() });
  const customer = { organizationId: world.org.id, eventTypeId: type.id, customerName: "Paula Beispiel", customerEmail: world.address("paula"), timeZone: "Europe/Berlin" };
  const talk = [says("customer", "Geht es auch abends?"), says("assistant", "Um 19 Uhr müsste ich nachfragen. Soll ich?"), says("customer", "Ja, gern."), says("system", "Der Gastgeber wurde gefragt.")];
  const waiting = await db.negotiation.create({
    data: { ...customer, status: "AWAITING_APPROVAL", approvalToken: `freigabe-${world.org.slug}`, pendingStart: inDays(6, "19:00"), pendingReason: "Arbeitet tagsüber", transcript: talk },
  });
  await db.negotiation.create({ data: { ...customer, status: "BOOKED", bookingId: booking.id, transcript: talk.slice(0, 3) } });
  const [organizationId, userId] = [world.org.id, world.hosts[0].id];
  await db.activity.createMany({
    data: [
      { organizationId, userId, area: "termine", text: `hat den Termin am {${inDays(3, "10:00").toISOString()}} von {0} an {0} übergeben`, people: [userId], bookingId: booking.id },
      { organizationId, actor: "Ein anderes Programm", area: "termine", text: "hat den Termin für alle verschoben", bookingId: groupId },
    ],
  });
  return { type, booking, request, course, groupId, waiting };
}

test("Kundenseiten", async ({ page, world }) => {
  const { type, booking, request, course } = await fill(world);
  for (const path of ["/", "/login", `/${world.org.slug}`, `/booking/${booking.manageToken}`, `/booking/${request.manageToken}`, `/booking/anfrage/${request.approvalToken}`]) {
    await page.goto(path);
    await check(page, path);
  }
  await page.goto(`/${world.org.slug}/${type.slug}`);
  await chooseDay(page);
  await check(page, "Zeit auswählen");
  await chooseTime(page);
  await page.getByRole("button", { name: "Kollegen einladen" }).click();
  await check(page, "Kontaktdaten");
  await page.goto(`/${world.org.slug}/${course.slug}`);
  await chooseDay(page);
  await expect(page.getByText("10 Plätze frei").first()).toBeVisible();
  await check(page, "Freie Plätze");
});

test("Bestätigung", async ({ page, world }) => {
  const type = await world.eventType({ locationType: "IN_PERSON", locationValue: "Hauptstr. 1, Berlin" });
  await page.goto(`/${world.org.slug}/${type.slug}`);
  await chooseDay(page);
  await chooseTime(page);
  await fillContact(page, "Erika Beispiel", world.address("erika"));
  await page.getByRole("button", { name: "Termin buchen" }).click();
  await expect(page.getByRole("heading", { name: "Der Termin steht" })).toBeVisible();
  await check(page, "Bestätigung");
});

test("Chat mit dem Assistenten", async ({ page, world }) => {
  const type = await world.eventType({ negotiation: { enabled: true } });
  await page.goto(`/${world.org.slug}/${type.slug}`);
  await page.getByRole("button", { name: "Sagen Sie uns, wann es Ihnen passt" }).click();
  await expect(page.getByRole("heading", { name: "Keine passende Zeit dabei?" })).toBeVisible();
  await expect(page.locator(".slot-btn").first()).toBeHidden();
  await check(page, "Chat beginnen");
  await page.getByLabel("Name").fill("Erika Beispiel");
  await page.getByLabel("E-Mail").fill(world.address("erika"));
  await page.getByLabel("Wann passt es Ihnen?").fill("Vormittags");
  await page.getByRole("button", { name: "Nachricht senden" }).click();
  await expect(page.getByText("Diese Zeiten sind frei:")).toBeVisible();
  await check(page, "Gespräch");
});

test("Einladung, Einstieg und Freigabe", async ({ page, world }) => {
  const { waiting } = await fill(world);
  const invitation = await db.invitation.create({ data: { organizationId: world.org.id, email: world.address("neu"), role: "MEMBER", invitedById: world.hosts[0].id, expiresAt: inDays(5, "10:00") } });
  for (const path of [`/invite/${invitation.token}`, `/verhandlung/freigabe/${waiting.approvalToken}`, "/verhandlung/freigabe/x?ergebnis=gebucht"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await check(page, path);
  }
  await db.membership.deleteMany({ where: { userId: world.hosts[1].id } });
  await world.signIn(page, world.hosts[1]);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/onboarding$/);
  await check(page, "Einstieg");
});

test.describe("Adresse ohne Seite", () => {
  test.use({ expectedErrors: /404/ });

  test("Fehlerseite", async ({ page }) => {
    await page.goto("/gibt-es-nicht");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await check(page, "404");
  });
});

const DAY = inDays(3, "10:00").toISOString().slice(0, 10);
const DASHBOARD = ["", "/bookings", `/bookings?zeit=woche&ab=${DAY}`, `/bookings?zeit=woche&ab=${DAY}&host=ich`, "/bookings/…", `/abwesenheit?von=${DAY}&bis=2027-03-31`, "/bookings/neu", "/bookings/…/uebergeben", "/bookings/…/verschieben", "/bookings/gruppe/…", "/kunden", "/kunden/…", "/availability", "/verhandlungen", "/konto", "/statistik", "/team", "/gestaltung", "/integrationen", "/integrationen/schnittstelle", "/settings", "/protokoll", "/betrieb", "/event-types/new", "/event-types/…", "/event-types/…?gruppe"];

for (const colorScheme of ["light", "dark"] as const) {
  // Der Dunkelmodus ändert nur die Farben
  const dark = colorScheme === "dark";
  test.describe(dark ? "dunkel" : "hell", () => {
    test.use({ colorScheme });

    for (const path of DASHBOARD) {
      test(`/dashboard${path}`, async ({ page, world }) => {
        const { type, booking, course, groupId } = await fill(world);
        await world.signIn(page);
        if (path === "/betrieb") await world.operate(world.hosts[0]);
        const customer = await db.attendee.findFirstOrThrow({ where: { email: world.address("erika"), bookingId: booking.id } });
        const own = world.hosts[0].id;
        await db.schedule.update({ where: { userId: own }, data: { overrides: [{ date: DAY, intervals: [] }] } });
        const id = path.startsWith("/kunden") ? customer.id : path.includes("/gruppe/") ? groupId : path.startsWith("/bookings") ? booking.id : path.endsWith("?gruppe") ? course.id : type.id;
        await page.goto(`/dashboard${path.replace("…", id).replace("host=ich", `host=${own}`)}`);
        if (path.startsWith("/abwesenheit")) await expect(page.getByRole("combobox", { name: /Was soll passieren/ }).first()).toBeVisible();
        if (path.includes("/gruppe/")) await page.getByText("Eine Absage").click();
        if (path.endsWith("/schnittstelle")) await page.evaluate(() => document.querySelectorAll("details").forEach((box) => (box.open = true)));
        if (path.endsWith("/uebergeben")) await expect(page.getByRole("radio").first()).toBeVisible();
        if (path.endsWith("/neu") || path.endsWith("/verschieben")) await page.locator(".slot-btn").first().waitFor();
        if (path === "/bookings/…" || path === "/kunden/…") await expect(page.getByRole("heading", { name: /Serie/ })).toBeVisible();
        await check(page, path, dark);
      });
    }

    test("Serie eintragen", async ({ page, world }) => {
      await fill(world);
      await world.signIn(page);
      await page.goto("/dashboard/bookings/neu");
      await page.getByLabel("Bei wem?").selectOption(world.hosts[0].id);
      await page.getByRole("button", { name: "Andere Uhrzeit eintragen" }).click();
      await page.getByLabel("Tag", { exact: true }).fill(DAY);
      await page.getByLabel("Beginn", { exact: true }).fill("10:00");
      await page.getByRole("button", { name: "Übernehmen" }).click();
      await page.getByLabel("Wiederholen").selectOption("Jede Woche");
      await expect(page.getByText("belegt", { exact: true })).toHaveCount(2);
      await check(page, "Serie eintragen", dark);
    });

    test("Menü und Rückfrage", async ({ page, world }) => {
      await fill(world);
      await world.signIn(page);
      await page.goto("/dashboard");
      await page.getByRole("button", { name: "Weitere Aktionen für Beratung" }).click();
      await check(page, "Menü", dark);
      await page.getByRole("button", { name: "Löschen" }).click();
      await check(page, "Rückfrage", dark);
    });
  });
}

test("Mit der Tastatur bleibt jedes Feld sichtbar", async ({ page, world }) => {
  const { type } = await fill(world);
  await world.signIn(page);
  for (const path of [`/event-types/${type.id}`, "/bookings/neu", "/availability", "/bookings", "/settings"]) {
    await page.goto(`/dashboard${path}`);
    if (path.endsWith("/neu")) await page.locator(".slot-btn").first().waitFor();
    const { stops, hidden } = await hiddenFocus(page);
    expect.soft(hidden, path).toEqual([]);
    expect(stops, path).toBeGreaterThan(20);
  }
});
