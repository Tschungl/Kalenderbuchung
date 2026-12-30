import { ALWAYS, inDays } from "@/test/fixtures";
import { addDays } from "@/lib/calendarGrid";
import { db } from "@/lib/db";
import { chooseDay, chooseTime, chosenDay, dayButton, expect, fillContact, openBeforeScripts, test } from "./support/world";

/** Jeden Tag zwei Stunden, in Weltzeit */
const MORNING = Object.fromEntries(Object.keys(ALWAYS).map((day) => [day, [{ start: "08:00", end: "10:00" }]]));
const minutes = (b: { startTime: Date; endTime: Date }) => (b.endTime.getTime() - b.startTime.getTime()) / 60_000;

test("Kunden wählen selbst, wie lang der Termin wird", async ({ page, world }) => {
  const type = await world.eventType({ moreDurations: [15, 60], slotStepMin: 15, hours: { enabled: true, beyond: false, weekly: MORNING } });
  await page.goto(`/${world.org.slug}`);
  await expect(page.getByText("15–60")).toBeVisible();
  await page.goto(`/${world.org.slug}/${type.slug}`);
  const choice = page.getByRole("group", { name: "Dauer" });
  await expect(choice.getByRole("radio")).toHaveCount(3);
  await expect(choice.getByRole("radio", { name: "30 Min." })).toBeChecked();
  await chooseDay(page);
  const [day, times] = [page.locator(".day-btn.is-selected"), page.locator(".slot-btn")];
  const chosen = await chosenDay(page);
  await expect(times).toHaveCount(7);

  // Am selben Tag passen weniger lange Termine
  await choice.getByRole("radio", { name: "60 Min." }).check();
  await expect(times).toHaveCount(5);
  await expect(day).toHaveAccessibleName(new RegExp(`^${chosen}`));
  await times.last().click();
  await expect(page.locator(".booking-stub")).toContainText("60 Minuten");
  await fillContact(page, "Erika Beispiel", world.address("erika"));
  await page.getByRole("button", { name: "Termin buchen" }).click();
  await expect(page.getByRole("heading", { name: "Der Termin steht" })).toBeVisible();
  const booking = await db.booking.findFirstOrThrow({ where: { organizationId: world.org.id } });
  expect(minutes(booking)).toBe(60);
  expect((await world.mails(world.address("erika")))[0]).toContain("Dauer: 60 Minuten");

  // Vom Rest des Tages bleibt eine Stunde, und beim Verschieben steht die Länge fest
  await page.goto(`/${world.org.slug}/${type.slug}?duration=15`);
  await times.first().waitFor();
  await page.getByRole("button", { name: "Nächster Monat" }).click();
  await dayButton(page, chosen).click();
  await expect(times).toHaveCount(4);
  await page.goto(`/booking/${booking.manageToken}`);
  await expect(page.getByText("60 Minuten")).toBeVisible();
  await page.getByRole("link", { name: "Termin verschieben" }).click();
  await chooseDay(page, 5);
  await expect(choice).toHaveCount(0);
  await expect(times).toHaveCount(5);
  await chooseTime(page);
  await page.getByRole("button", { name: "Termin verschieben" }).click();
  await expect(page.getByRole("heading", { name: "Der Termin ist verschoben" })).toBeVisible();
  const moved = await db.booking.findFirstOrThrow({ where: { organizationId: world.org.id, status: "CONFIRMED" } });
  expect(minutes(moved)).toBe(60);
});

test("Eine früh angeklickte Dauer zählt, noch bevor die Skripte geladen sind", async ({ page, world }) => {
  const type = await world.eventType({ moreDurations: [60] });
  const finish = await openBeforeScripts(page, `/${world.org.slug}/${type.slug}`);
  await page.getByText("60 Min.", { exact: true }).click();
  await finish();
  await expect(page.getByRole("radio", { name: "60 Min." })).toBeChecked();
  await expect(page.getByText("60 Minuten", { exact: true })).toBeVisible();
});

test("Ein Link wählt die Dauer vor, auch nach dem Wechsel der Sprache", async ({ page, world }) => {
  await db.organization.update({ where: { id: world.org.id }, data: { language: null } });
  const type = await world.eventType({ moreDurations: [60] });
  const query = `?duration=60&name=Erika&email=${world.address("erika")}`;
  await page.goto(`/${world.org.slug}${query}`);
  await page.getByRole("link", { name: /Beratung/ }).click();
  await expect(page).toHaveURL(new RegExp(`/${type.slug}\\?duration=60&name=Erika`));
  await expect(page.getByRole("radio", { name: "60 Min." })).toBeChecked();
  await page.getByRole("link", { name: "English" }).click();
  await expect(page.getByRole("group", { name: "Duration" }).getByRole("radio", { name: "60" })).toBeChecked();
  await chooseTime(page);
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Erika");
  // Was es nicht gibt, zählt nicht
  await page.goto(`/${world.org.slug}/${type.slug}?duration=45`);
  await expect(page.getByRole("radio", { name: "30 Min." })).toBeChecked();
});

test("Inhaber legt Längen, Tage und Zeitraum fest", async ({ page, world }) => {
  const type = await world.eventType({ title: "Messe" });
  // Dienstag bis Donnerstag in mindestens 80 Tagen, weiter weg als die üblichen 60 Tage
  let tuesday = inDays(80, "12:00");
  while (tuesday.getUTCDay() !== 2) tuesday = new Date(tuesday.getTime() + 86_400_000);
  const from = tuesday.toISOString().slice(0, 10);
  await world.signIn(page);
  await page.goto(`/dashboard/event-types/${type.id}`);
  const save = async () => {
    await page.getByRole("button", { name: "Speichern" }).click();
    return page.getByRole("alert").filter({ hasText: /\S/ }).first();
  };

  await page.getByRole("switch", { name: /Kunden wählen die Dauer selbst/ }).check();
  const lengths = page.getByRole("group", { name: "Zur Wahl stehen" });
  await expect(lengths.getByRole("checkbox", { name: "30 Min.", exact: true })).toBeDisabled();
  await expect(await save()).toContainText("mindestens eine weitere Dauer");
  await lengths.getByRole("checkbox", { name: "60 Min.", exact: true }).check();

  await page.getByText("Nur zu bestimmten Zeiten", { exact: true }).click();
  for (const day of ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag"]) await page.getByLabel(day, { exact: true }).uncheck();
  await expect(await save()).toContainText("mindestens einen Wochentag");
  await page.getByLabel("Mittwoch", { exact: true }).check();
  await page.getByLabel("Mittwoch, Beginn 1").fill("14:00");
  await page.getByLabel("Mittwoch, Ende 1").fill("15:30");

  await page.getByText("Fester Zeitraum", { exact: true }).click();
  await page.getByLabel("Erster buchbarer Tag").fill(from);
  await page.getByLabel("Letzter buchbarer Tag").fill(addDays(from, 9));
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Gespeichert" })).toBeVisible();
  expect(await db.eventType.findUniqueOrThrow({ where: { id: type.id } })).toMatchObject({
    durationMin: 30, moreDurations: [60], bookableFrom: from, bookableUntil: addDays(from, 9),
    hours: { enabled: true, beyond: false, weekly: { "3": [{ start: "14:00", end: "15:30" }] } },
  });
  // Nach dem Neuladen steht alles wieder da
  await page.reload();
  await expect(lengths.getByRole("checkbox", { name: "60 Min.", exact: true })).toBeChecked();
  await expect(page.getByLabel("Mittwoch, Ende 1")).toHaveValue("15:30");
  await expect(page.getByLabel("Letzter buchbarer Tag")).toHaveValue(addDays(from, 9));

  // Der Kalender öffnet sich dort, wo es etwas zu buchen gibt: zwei Mittwoche
  await page.goto(`/${world.org.slug}/${type.slug}`);
  await page.locator(".slot-btn").first().waitFor();
  await expect(page.locator(".day-btn.is-selected")).toHaveText(String(Number(addDays(from, 1).slice(8))));
  await page.getByRole("radio", { name: "60 Min." }).check();
  await expect(page.locator(".slot-btn")).toHaveCount(3);
  await page.goto("/dashboard");
  await expect(page.getByText("30–60")).toBeVisible();
});

test("Ist der Zeitraum vorbei, steht das auf der Buchungsseite, im Dashboard und nicht mehr auf der Übersicht", async ({ page, world }) => {
  const today = new Date().toISOString().slice(0, 10);
  const over = await world.eventType({ title: "Herbstaktion", bookableFrom: addDays(today, -30), bookableUntil: addDays(today, -3), negotiation: { enabled: true } });
  await world.eventType({ title: "Beratung" });
  await page.goto(`/${world.org.slug}`);
  await expect(page.getByText("Beratung", { exact: true })).toBeVisible();
  await expect(page.getByText("Herbstaktion")).toHaveCount(0);
  await page.goto(`/${world.org.slug}/${over.slug}`);
  await expect(page.getByText(/^Der letzte buchbare Tag war /)).toBeVisible();
  await expect(page.locator(".slot-btn")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sagen Sie uns, wann es Ihnen passt" })).toHaveCount(0);
  await world.signIn(page);
  await page.goto("/dashboard");
  await expect(page.getByText("Zeitraum vorbei")).toBeVisible();
});
