import type { Page } from "@playwright/test";
import { db } from "@/lib/db";
import { nextHolidays } from "@/lib/holidays";
import { inDays } from "@/test/fixtures";
import { expect, loginAs, test, type Person, type World } from "./support/world";

/** Der simulierte Teamkalender ist täglich um 14 Uhr (UTC) belegt, der Hauptkalender um 11 Uhr */
const TEAM = "team@group.calendar.google.com";
const card = (page: Page) => page.getByRole("region", { name: "Kalender", exact: true });
const personFor = (world: World, name: string): Person => ({ sub: `${name}-${world.org.slug}`, email: world.address(name), name });

/** Freie Stunden (UTC) in vier Tagen, so wie sie die Buchungsseite bekommt */
async function freeHours(page: Page, world: World, slug: string) {
  const range = new URLSearchParams({ org: world.org.slug, event: slug, from: inDays(4, "00:00").toISOString(), to: inDays(5, "00:00").toISOString() });
  const { starts } = await (await page.request.get(`/api/slots?${range}`)).json();
  return (starts as number[]).map((minutes) => new Date(minutes * 60_000).getUTCHours());
}

async function saveCalendars(page: Page) {
  await card(page).getByRole("button", { name: "Kalender speichern" }).click();
  await expect(card(page).getByRole("status")).toContainText("Kalender gespeichert");
}

test("ein weiteres Google-Konto zählt mit und bekommt auf Wunsch die neuen Termine", async ({ page, world }) => {
  const { slug } = await world.eventType({ durationMin: 60, slotStepMin: 60 });
  const second = personFor(world, "privat");
  await world.signIn(page);
  await page.goto("/dashboard/availability");
  await expect(card(page).getByLabel(/Mein Kalender/)).toBeChecked();
  await expect(card(page).getByLabel(/Mein Kalender/)).toBeDisabled(); // hier kommen neue Termine hinein
  expect(await freeHours(page, world, slug)).toEqual(expect.arrayContaining([13, 14, 15]));

  await loginAs(page, second);
  await card(page).getByRole("button", { name: "Weiteren Google Kalender verbinden" }).click();
  const added = card(page).getByRole("region", { name: second.email });
  await expect(added.getByLabel(/Mein Kalender/)).toBeChecked();
  // Neue Termine gehen erst einmal weiter ins erste Konto
  await expect(card(page).getByLabel("Neue Termine eintragen in")).toHaveValue(JSON.stringify([(await db.account.findFirstOrThrow({ where: { userId: world.hosts[0].id }, orderBy: { createdAt: "asc" } })).providerAccountId, "primary"]));

  await added.getByLabel("Team").check();
  await card(page).getByLabel("Neue Termine eintragen in").selectOption(JSON.stringify([second.sub, TEAM]));
  await expect(added.getByLabel(/Team/)).toBeDisabled();
  await saveCalendars(page);
  await page.reload();
  await expect(added.getByLabel(/Team/)).toBeChecked();

  const hours = await freeHours(page, world, slug);
  expect(hours).toContain(13);
  expect(hours).not.toContain(11);
  expect(hours).not.toContain(14);

  await world.book(page, slug, "Kim", inDays(4, "09:00"));
  expect(await world.calendar(world.hosts[0])).toEqual([]);
  expect(await world.calendar(second.sub)).toEqual([expect.objectContaining({ calendar: TEAM, summary: expect.stringContaining("Kim") })]);

  // Eine Absage löscht den Termin im selben Kalender, auch wenn inzwischen ein anderer eingestellt ist
  await db.user.update({ where: { id: world.hosts[0].id }, data: { targetAccountId: null, targetCalendarId: "primary" } });
  const { manageToken } = await db.booking.findFirstOrThrow({ where: { organizationId: world.org.id } });
  await page.goto(`/booking/${manageToken}`);
  await page.getByRole("button", { name: "Termin absagen" }).click();
  await page.getByRole("button", { name: "Ja, absagen" }).click();
  await expect.poll(() => world.calendar(second.sub)).toEqual([]);
});

test("Outlook lässt sich dazunehmen und wieder trennen", async ({ page, world }) => {
  const { slug } = await world.eventType({ durationMin: 60, slotStepMin: 60 });
  const outlook = personFor(world, "firma");
  await world.signIn(page);
  await page.goto("/dashboard/availability");
  await loginAs(page, outlook);
  await card(page).getByRole("button", { name: "Outlook verbinden" }).click();
  const added = card(page).getByRole("region", { name: outlook.email });
  await added.getByLabel("Team").check();
  await card(page).getByLabel("Neue Termine eintragen in").selectOption(JSON.stringify([outlook.sub, "primary"]));
  await saveCalendars(page);
  expect(await freeHours(page, world, slug)).not.toContain(14);
  await world.book(page, slug, "Kim", inDays(4, "09:00"));
  expect(await world.calendar(outlook.sub)).toEqual([expect.objectContaining({ calendar: "primary", subject: expect.stringContaining("Kim") })]);
  expect((await db.booking.findFirstOrThrow({ where: { organizationId: world.org.id } })).meetingUrl).toContain("teams.microsoft.com");
  await page.goto("/dashboard/team");
  await expect(page.getByText("Outlook / Microsoft 365").first()).toBeVisible();

  await page.goto("/dashboard/availability");
  await added.getByRole("button", { name: /Weitere Aktionen/ }).click();
  await page.getByRole("button", { name: "Trennen" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Trennen" }).click();
  await expect(added).toHaveCount(0);
  expect(await freeHours(page, world, slug)).toContain(14);
  // Das letzte Konto bleibt, sonst käme niemand mehr in den Zugang
  await card(page).getByRole("button", { name: /Weitere Aktionen/ }).click();
  await expect(page.getByRole("button", { name: "Neu verbinden" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Trennen" })).toHaveCount(0);
});

test("ein Konto ohne Erlaubnis oder mit eigenem Zugang stört die vorhandenen Kalender nicht", async ({ page, world }) => {
  const { slug } = await world.eventType({ durationMin: 60, slotStepMin: 60 });
  const second = personFor(world, "zweit");
  await world.signIn(page);
  await page.goto("/dashboard/availability");
  await loginAs(page, { ...second, noCalendar: true });
  await card(page).getByRole("button", { name: "Weiteren Google Kalender verbinden" }).click();
  const added = card(page).getByRole("region", { name: second.email });
  await expect(added).toContainText("darf diesen Kalender nicht lesen");
  expect(await freeHours(page, world, slug)).toContain(13);
  // Mit Erlaubnis noch einmal
  await loginAs(page, second);
  await added.getByRole("button", { name: "Neu verbinden", exact: true }).first().click();
  await expect(added.getByLabel(/Mein Kalender/)).toBeChecked();

  // Dieses Konto gehört jetzt hierher. Eine Kollegin kann es nicht auch noch verbinden.
  await page.context().clearCookies();
  await world.signIn(page, world.hosts[1]);
  await page.goto("/dashboard/availability");
  await card(page).getByRole("button", { name: "Weiteren Google Kalender verbinden" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "schon einen eigenen Zugang" })).toBeVisible();
  await page.getByRole("link", { name: "Zurück zu deinen Kalendern" }).click();
  await expect(card(page).getByRole("region")).toHaveCount(1);
});

test("fehlt bei Google das Häkchen zum Eintragen, sagt die App sofort, was zu tun ist", async ({ page, world }) => {
  const { slug } = await world.eventType({ durationMin: 60, slotStepMin: 60 });
  const host = world.hosts[0];
  const { providerAccountId } = await db.account.findFirstOrThrow({ where: { userId: host.id } });
  const person = { sub: providerAccountId, email: host.email!, name: host.name! };
  await world.signIn(page);
  await page.goto("/dashboard/availability");
  await loginAs(page, { ...person, onlyRead: true });
  await card(page).getByRole("button", { name: /Weitere Aktionen/ }).click();
  await page.getByRole("button", { name: "Neu verbinden" }).click();
  await expect(card(page)).toContainText("nichts eintragen");
  await expect(card(page)).toContainText("setze bei Google alle Häkchen");
  // Kunden sehen lieber keine Zeiten als bei jeder Buchung eine Fehlermeldung
  expect(await freeHours(page, world, slug)).toEqual([]);
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "In deinen Kalender lässt sich nichts eintragen" })).toBeVisible();
  await page.getByRole("link", { name: "Kalender prüfen" }).click();
  await loginAs(page, person);
  await card(page).getByRole("button", { name: "Neu verbinden", exact: true }).first().click();
  await expect(card(page).getByLabel(/Mein Kalender/)).toBeChecked();
  await expect(card(page)).not.toContainText("nichts eintragen");
  expect(await freeHours(page, world, slug)).toContain(13);
});

test("ein gelöschter Kalender fällt auf und lässt sich beheben", async ({ page, world }) => {
  const { slug } = await world.eventType({ durationMin: 60, slotStepMin: 60 });
  await db.account.updateMany({ where: { userId: world.hosts[0].id }, data: { busyCalendars: ["primary", "gibt-es-nicht-mehr"] } });
  // Lieber keine Zeiten als doppelt gebuchte
  expect(await freeHours(page, world, slug)).toEqual([]);
  await world.signIn(page);
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Dein Kalender ist nicht mehr lesbar" })).toBeVisible();
  await page.getByRole("link", { name: "Kalender prüfen" }).click();
  await expect(card(page)).toContainText("nicht mehr da");
  await saveCalendars(page);
  await expect(card(page)).not.toContainText("nicht mehr da");
  expect(await freeHours(page, world, slug)).toContain(13);
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Dein Kalender ist nicht mehr lesbar" })).toHaveCount(0);
});

test("an Feiertagen ist niemand buchbar", async ({ page, world }) => {
  const { slug } = await world.eventType({ durationMin: 60, slotStepMin: 60, maxDaysAhead: 365 });
  await world.signIn(page);
  await page.goto("/dashboard/availability");
  await page.getByLabel("Gesetzliche Feiertage").selectOption({ label: "Bayern" });
  const [holiday] = nextHolidays("DE-BY", inDays(2, "00:00").toISOString().slice(0, 10), 1);
  await expect(page.getByText(/An diesen Tagen kann dich niemand buchen/)).toBeVisible();
  await page.getByRole("button", { name: "Verfügbarkeit speichern" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Verfügbarkeit gespeichert" })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Gesetzliche Feiertage")).toHaveValue("DE-BY");
  const range = new URLSearchParams({ org: world.org.slug, event: slug, from: `${holiday.date}T00:00:00Z`, to: `${holiday.date}T23:59:00Z` });
  expect((await (await page.request.get(`/api/slots?${range}`)).json()).starts).toEqual([]);

  // Bei Feiertagen nach dem Mond steht dabei, dass sie sich verschieben können
  await expect(page.getByText(/richten sich nach dem Mond/)).toHaveCount(0);
  await page.getByLabel("Gesetzliche Feiertage").selectOption({ label: "Vereinigte Arabische Emirate, auch Dubai" });
  await expect(page.getByText(/richten sich nach dem Mond/)).toBeVisible();
});
