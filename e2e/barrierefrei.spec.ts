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

/** Prüft die Seite nach WCAG 2.2 AA und darauf, dass nichts seitlich übersteht. */
async function check(page: Page, name: string, onlyColors = false) {
  await settled(page);
  const axe = new AxeBuilder({ page });
  const { violations } = await (onlyColors ? axe.withRules(["color-contrast"]) : axe.withTags(ALL_RULES)).analyze();
  const found = violations.map((v) => `${v.id}: ${v.help}\n    ${v.nodes.slice(0, 3).map((n) => n.html.slice(0, 160)).join("\n    ")}`);
  expect.soft(found, `${name}: Barrierefreiheit`).toEqual([]);
  const tooWide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect.soft(tooWide, `${name}: seitlich scrollbar`).toBeLessThanOrEqual(0);
}

/** Alle Arten von Fragen */
const QUESTIONS = Object.keys(QUESTION_KINDS).map((kind, i) => ({
  id: kind, text: `Frage zu ${kind}`, kind, required: i % 2 === 0, options: hasOptions(kind as QuestionKind) ? ["Erstens", "Zweitens"] : [],
}));

async function fill(world: World) {
  const type = await world.eventType({
    title: "Beratung", description: "Wir besprechen Ihr Anliegen.", maxGuests: 2, changeNoticeMin: 1440, maxPerDay: 20,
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
  return { type, booking, request, course, groupId };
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

test.describe("Adresse ohne Seite", () => {
  test.use({ expectedErrors: /404/ });

  test("Fehlerseite", async ({ page }) => {
    await page.goto("/gibt-es-nicht");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await check(page, "404");
  });
});

const DAY = inDays(3, "10:00").toISOString().slice(0, 10);
const DASHBOARD = ["", "/bookings", `/bookings?zeit=woche&ab=${DAY}`, `/bookings?zeit=woche&ab=${DAY}&host=ich`, "/bookings/…", `/abwesenheit?von=${DAY}&bis=2027-03-31`, "/bookings/neu", "/bookings/…/uebergeben", "/bookings/…/verschieben", "/bookings/gruppe/…", "/kunden", "/kunden/…", "/availability", "/verhandlungen", "/konto", "/statistik", "/team", "/gestaltung", "/integrationen", "/integrationen/schnittstelle", "/settings", "/event-types/new", "/event-types/…", "/event-types/…?gruppe"];

for (const colorScheme of ["light", "dark"] as const) {
  // Der Dunkelmodus ändert nur die Farben
  const dark = colorScheme === "dark";
  test.describe(dark ? "dunkel" : "hell", () => {
    test.use({ colorScheme });

    for (const path of DASHBOARD) {
      test(`/dashboard${path}`, async ({ page, world }) => {
        const { type, booking, course, groupId } = await fill(world);
        await world.signIn(page);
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
