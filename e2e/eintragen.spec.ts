import type { Page } from "@playwright/test";
import { db } from "@/lib/db";
import { formatDay } from "@/lib/calendarGrid";
import { inDays } from "@/test/fixtures";
import { chooseDay, chooseTime, expect, openBeforeScripts, test } from "./support/world";

const isoDay = (date: Date) => date.toISOString().slice(0, 10);

/** Eine Uhrzeit eintippen, die nicht unter den freien steht */
async function ownTime(page: Page, date: Date) {
  const open = page.getByRole("button", { name: "Andere Uhrzeit eintragen" });
  if (await open.isVisible()) await open.click();
  await page.getByLabel("Tag", { exact: true }).fill(isoDay(date));
  await page.getByLabel("Beginn", { exact: true }).fill(date.toISOString().slice(11, 16));
  await page.getByRole("button", { name: "Übernehmen" }).click();
}

const enter = (page: Page) => page.getByRole("button", { name: "Termin eintragen" }).click();
const status = (page: Page) => page.getByRole("status").filter({ hasText: "im Kalender" });

test("ein Anruf ohne E-Mail-Adresse, danach der Folgetermin am Abend", async ({ page, world }) => {
  const [anna] = world.hosts;
  await world.eventType({ title: "Beratung", maxDaysAhead: 2, minNoticeMin: 10_000 });
  await world.signIn(page);
  await page.goto("/dashboard");
  await page.getByRole("link", { name: "Termin eintragen" }).click();
  await expect(page.getByRole("heading", { name: "Termin eintragen", level: 1 })).toBeVisible();

  // Der nächste Monat liegt weit hinter dem, was Kunden buchen dürften
  await chooseDay(page);
  const time = await chooseTime(page);
  await expect(page.getByText(`bis ${time.slice(0, 3)}`)).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill("Karla Kunde");
  await page.getByLabel("Firma (optional)").fill("Kunde & Co.");
  await page.getByLabel("Telefon (optional)").fill("030 5550123");
  await page.getByLabel("Anliegen (optional)").fill("Dach undicht");
  await enter(page);
  await expect(status(page)).toContainText("Beratung mit Karla Kunde steht am");
  await expect(status(page)).toContainText(`${time} UTC`);
  await expect(status(page)).toContainText("Ohne E-Mail-Adresse geht keine Nachricht raus.");
  const [entry] = await world.calendar(anna);
  expect(entry).toMatchObject({ summary: `Beratung: ${world.org.name} und Kunde & Co. (Karla Kunde) (DE)` });
  expect(entry.attendees ?? []).toEqual([]);

  const row = page.getByRole("button", { name: /Weitere Aktionen: Beratung mit Karla Kunde/ });
  await row.click();
  await expect(page.getByRole("link", { name: "Anrufen" })).toHaveAttribute("href", "tel:0305550123");
  await expect(page.getByRole("button", { name: "Link für den Kunden kopieren" })).toBeVisible();
  await expect(page.getByRole("link", { name: "E-Mail schreiben" })).toHaveCount(0);
  await page.getByRole("link", { name: "Folgetermin eintragen" }).click();
  await expect(page.getByText("Für Karla Kunde")).toBeVisible();
  await expect(page.getByLabel("Telefon (optional)")).toHaveValue("030 5550123");
  await expect(page.getByLabel("Firma (optional)")).toHaveValue("Kunde & Co.");
  const evening = inDays(50, "21:35");
  await ownTime(page, evening);
  await expect(page.getByText(`${formatDay(isoDay(evening), "de-DE")} ${evening.getUTCFullYear()}`)).toBeVisible();
  await enter(page);
  await expect(status(page)).toContainText("21:35 UTC");

  // Beide Termine gehören zur selben Person
  await status(page).getByRole("link", { name: "Alle Termine mit Karla Kunde" }).click();
  await expect(page.getByRole("heading", { name: "Karla Kunde", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "030 5550123" }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /Weitere Aktionen: Beratung mit Karla Kunde/ })).toHaveCount(2);
});

test("im Team bei einer bestimmten Person, mit eigener Frage und gewählter Dauer", async ({ page, world }) => {
  const [, ben] = world.hosts;
  await world.eventType({ title: "Beratung" });
  const questions = [
    { id: "ziel", text: "Was ist das Ziel?", kind: "text", required: true },
    { id: "nummer", text: "Unter welcher Nummer sind Sie erreichbar?", kind: "phone", required: true },
  ];
  const team = await world.eventType({ title: "Erstkontakt", mode: "ROUND_ROBIN", moreDurations: [60], intake: { enabled: true, mode: "form", questions } });
  await world.signIn(page);
  await page.goto("/dashboard/bookings/neu");
  const email = world.address("mia");
  await page.getByLabel("Name", { exact: true }).fill("Mia");
  await page.getByLabel("E-Mail (optional)").fill(email);
  await page.getByLabel("Meeting-Typ").selectOption("Erstkontakt");
  await page.getByLabel("Bei wem?").selectOption(ben.name!);
  await expect(page.getByText(`Findet bei ${ben.name} statt.`)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`typ=${team.slug}&bei=${ben.id}`));
  await page.getByText("60 Min.").click();
  await chooseDay(page);
  await chooseTime(page, "10:00");
  await expect(page.getByText("bis 11:00 Uhr")).toBeVisible();
  // Was schon eingetippt war, ist noch da. Fragen dürfen offen bleiben.
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Mia");
  await page.getByLabel("Unter welcher Nummer sind Sie erreichbar? (optional)").fill("0171 5550123");
  await enter(page);
  await expect(status(page)).toContainText(`Die Bestätigung geht an ${email}.`);
  const booking = await db.booking.findFirstOrThrow({ where: { eventTypeId: team.id }, include: { attendees: true } });
  expect(booking).toMatchObject({ hostId: ben.id, enteredById: world.hosts[0].id, attendees: [{ name: "Mia", email, phone: "0171 5550123" }] });
  expect(booking.endTime.getTime() - booking.startTime.getTime()).toBe(60 * 60_000);
  expect((await world.mails(email))[0]).toContain("Erstkontakt");
  const [toBen] = await world.mails(ben.email!);
  expect(toBen).toContain(`${world.hosts[0].name} hat „Erstkontakt“ mit Mia für dich eingetragen.`);
});

test("verschieben, auch außerhalb der freien Zeiten, aber nie doppelt", async ({ page, world }) => {
  const { slug } = await world.eventType({ title: "Beratung", slotStepMin: 60 });
  const { email, booking } = await world.book(page, slug, "Kim", inDays(9, "09:00"));
  await world.book(page, slug, "Paul", inDays(9, "14:00"));
  await world.signIn(page);
  await page.goto("/dashboard/bookings");
  await page.getByRole("button", { name: /Weitere Aktionen: Beratung mit Kim/ }).click();
  await page.getByRole("link", { name: "Verschieben" }).click();
  await expect(page.getByText(/Beratung mit Kim, bisher am .* 09:00 UTC/)).toBeVisible();
  const move = page.getByRole("button", { name: "Termin verschieben" });
  await move.click();
  await expect(page.getByText("Wähle zuerst eine Zeit aus.")).toBeVisible();
  await ownTime(page, inDays(9, "14:20"));
  await move.click();
  await expect(page.getByText("Du hast zu dieser Zeit schon etwas vor. Wähle eine andere.")).toBeVisible();
  await page.getByRole("button", { name: "Andere Zeit wählen" }).click();
  await ownTime(page, inDays(9, "14:30"));
  await move.click();
  await expect(page.getByRole("status").filter({ hasText: "Beratung mit Kim ist jetzt am" })).toContainText("14:30 UTC");
  expect((await world.mails(email, 2))[1]).toContain("Subject: Verschoben: Beratung am");
  expect(await db.booking.findFirst({ where: { rescheduledFromId: booking.id } })).toMatchObject({ status: "CONFIRMED", startTime: inDays(9, "14:30") });
});

test("wer sofort lostippt, verliert nichts", async ({ page, world }) => {
  await world.eventType({ title: "Beratung" });
  const second = await world.eventType({ title: "Workshop" });
  await world.signIn(page);
  const finish = await openBeforeScripts(page, "/dashboard/bookings/neu");
  await page.getByLabel("Name", { exact: true }).fill("Karla");
  await page.getByLabel("Meeting-Typ").selectOption("Workshop");
  await finish();
  await expect(page).toHaveURL(new RegExp(`typ=${second.slug}`));
  await expect(page.getByLabel("Meeting-Typ")).toHaveValue(second.slug);
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Karla");
});

test("wer nirgends Gastgeber ist, erfährt es", async ({ page, world }) => {
  const [, ben] = world.hosts;
  await world.eventType({ title: "Beratung" });
  await world.signIn(page, ben);
  await page.goto("/dashboard/bookings/neu");
  await expect(page.getByText("Du bist noch bei keinem Meeting-Typ als Gastgeber eingetragen.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Termin eintragen" })).toHaveCount(0);
});
