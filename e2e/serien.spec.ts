import type { Page } from "@playwright/test";
import { db } from "@/lib/db";
import { formatDay } from "@/lib/calendarGrid";
import { inDays } from "@/test/fixtures";
import { chooseDay, chooseTime, expect, test } from "./support/world";

const isoDay = (date: Date) => date.toISOString().slice(0, 10);
/** Jede Woche um 18 Uhr, der erste Termin in 8 Tagen */
const evening = (week: number) => inDays(8 + 7 * week, "18:00");
const box = (page: Page, date: Date) => page.getByRole("checkbox", { name: `${date.getUTCDate()}. ${date.toLocaleDateString("de-DE", { month: "long", timeZone: "UTC" })} ${date.getUTCFullYear()}` });
const summary = (page: Page) => page.getByRole("group", { name: "Termine der Serie" }).getByRole("status");

async function firstDate(page: Page, date: Date) {
  await page.getByRole("button", { name: "Andere Uhrzeit eintragen" }).click();
  await page.getByLabel("Tag", { exact: true }).fill(isoDay(date));
  await page.getByLabel("Beginn", { exact: true }).fill(date.toISOString().slice(11, 16));
  await page.getByRole("button", { name: "Übernehmen" }).click();
}

test("jede Woche zur selben Zeit eintragen und den Rest wieder absagen", async ({ page, world }) => {
  const [anna] = world.hosts;
  const { slug } = await world.eventType({ title: "Beratung", slotStepMin: 60 });
  // In der zweiten Woche ist schon jemand da, in der dritten hat Anna frei
  await world.book(page, slug, "Paul", evening(1));
  await db.schedule.update({ where: { userId: anna.id }, data: { overrides: [{ date: isoDay(evening(2)), intervals: [] }] } });
  await world.signIn(page);
  await page.goto("/dashboard/bookings/neu");
  const email = world.address("kim");
  await page.getByLabel("Name", { exact: true }).fill("Kim");
  await page.getByLabel("E-Mail (optional)").fill(email);
  await expect(page.getByLabel("Wiederholen")).toHaveCount(0);
  await firstDate(page, evening(0));
  await page.getByLabel("Wiederholen").selectOption("Jede Woche");
  await page.getByLabel("Anzahl").selectOption("4 Termine");

  await expect(summary(page)).toHaveText(`2 Termine, der letzte am ${formatDay(isoDay(evening(3)), "de-DE")} ${evening(3).getUTCFullYear()}. 2 Tage fallen aus.`);
  await expect(box(page, evening(1))).toBeDisabled();
  await expect(box(page, evening(2))).not.toBeChecked();
  await expect(page.getByText("Nicht da", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "2 Termine eintragen" })).toBeEnabled();
  // Statt der ausgefallenen zwei weitere. Am freien Tag kommt Anna doch.
  await page.getByRole("button", { name: "Dafür 2 anhängen" }).click();
  await expect(page.getByLabel("Anzahl")).toHaveValue("6");
  await box(page, evening(2)).check();
  await box(page, evening(5)).uncheck();
  await page.getByRole("button", { name: "4 Termine eintragen" }).click();

  const notice = page.getByRole("status").filter({ hasText: "im Kalender" });
  await expect(notice).toContainText("4 Termine");
  await expect(notice).toContainText(`Die Bestätigung mit allen Terminen geht an ${email}.`);
  const wanted = [0, 2, 3, 4].map(evening);
  const bookings = await db.booking.findMany({ where: { organizationId: world.org.id, seriesId: { not: null } }, orderBy: { startTime: "asc" } });
  expect(bookings.map((b) => b.startTime)).toEqual(wanted);
  expect(await world.calendar(anna)).toHaveLength(5);
  const [confirmation, ...others] = await world.mails(email);
  expect(others).toEqual([]);
  expect(confirmation).toContain("4 Termine ab");

  // Ab dem zweiten Termin alles absagen
  await page.goto(`/dashboard/bookings/${bookings[1].id}`);
  const series = page.locator("section").filter({ has: page.getByRole("heading", { name: "Serie mit 4 Terminen" }) });
  await expect(series.getByRole("listitem")).toHaveCount(4);
  await series.getByRole("button", { name: "Diesen und alle folgenden absagen" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("3 Termine");
  await dialog.getByLabel("Grund").fill("Ziel erreicht");
  await dialog.getByRole("button", { name: "3 Termine absagen" }).click();
  await expect(page.getByText("abgesagt", { exact: true })).toBeVisible();
  await expect(series).toHaveCount(0);
  // Was abgesagt ist, lässt sich nicht mehr verschieben, aber neu ansetzen
  await expect(page.getByRole("link", { name: "Verschieben" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Neuen Termin eintragen" })).toBeVisible();
  await expect.poll(async () => (await world.mails(email, 2)).length).toBe(2);
  expect((await world.mails(email, 2))[1]).toContain("Ziel erreicht");
  expect(await db.booking.count({ where: { organizationId: world.org.id, seriesId: { not: null }, status: "CONFIRMED" } })).toBe(1);
  await expect.poll(async () => (await world.calendar(anna)).length).toBe(2);
});

test("im Team erst nach der Wahl der Person, und eine andere Uhrzeit behält die Serie", async ({ page, world }) => {
  const [, ben] = world.hosts;
  await world.eventType({ title: "Erstkontakt", mode: "ROUND_ROBIN", slotStepMin: 60 });
  await world.signIn(page);
  await page.goto("/dashboard/bookings/neu");
  await chooseDay(page);
  await chooseTime(page, "10:00");
  await expect(page.getByLabel("Wiederholen")).toBeDisabled();
  await expect(page.getByText("Für eine Serie wähle oben zuerst aus, bei wem sie stattfindet.")).toBeVisible();
  await page.getByLabel("Bei wem?").selectOption(ben.name!);
  await expect(page.getByText(`Findet bei ${ben.name} statt.`)).toBeVisible();
  await chooseDay(page);
  await chooseTime(page, "10:00");
  await page.getByLabel("Wiederholen").selectOption("Alle 2 Wochen");
  await page.getByLabel("Anzahl").selectOption("3 Termine");
  await expect(summary(page)).toContainText("3 Termine, der letzte am");
  await page.getByRole("button", { name: "Andere Zeit wählen" }).click();
  await expect(page.getByRole("button", { name: "Termin eintragen", exact: true })).toBeVisible();
  await chooseTime(page, "13:00");
  await page.getByLabel("Name", { exact: true }).fill("Mia");
  await page.getByRole("button", { name: "3 Termine eintragen" }).click();
  await expect(page.getByRole("status").filter({ hasText: "im Kalender" })).toContainText("3 Termine");
  const starts = (await db.booking.findMany({ where: { organizationId: world.org.id }, orderBy: { startTime: "asc" } })).map((b) => {
    expect(b).toMatchObject({ hostId: ben.id, status: "CONFIRMED" });
    return b.startTime.getTime();
  });
  expect(starts.map((s) => (s - starts[0]) / 86_400_000)).toEqual([0, 14, 28]);

  // Auf der Seite des Kunden steht die Serie als Ganzes
  await page.getByRole("link", { name: "Alle Termine mit Mia" }).click();
  await page.getByRole("button", { name: "Alle 3 absagen" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "3 Termine absagen" }).click();
  await expect(page.getByText("abgesagt", { exact: true })).toHaveCount(3);
  await expect(page.getByRole("heading", { name: /^Serie/ })).toHaveCount(0);
});

test.describe("ohne Verbindung", () => {
  test.use({ expectedErrors: /slots\/at/ });

  test("lässt sich die Prüfung wiederholen", async ({ page, world }) => {
    await world.eventType({ title: "Beratung" });
    await world.signIn(page);
    await page.goto("/dashboard/bookings/neu");
    await firstDate(page, evening(0));
    await page.route(/\/api\/slots\/at\b/, (route) => route.abort());
    await page.getByLabel("Wiederholen").selectOption("Jede Woche");
    await expect(summary(page)).toContainText("ließ sich gerade nicht prüfen");
    // Eintragen geht trotzdem, geprüft wird dabei ohnehin noch einmal
    await expect(page.getByRole("button", { name: "10 Termine eintragen" })).toBeEnabled();
    await page.unroute(/\/api\/slots\/at\b/);
    await page.getByRole("button", { name: "Noch einmal prüfen" }).click();
    await expect(summary(page)).toContainText("10 Termine, der letzte am");
  });
});
