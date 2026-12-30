import type { User } from "@prisma/client";
import { db } from "@/lib/db";
import { inDays } from "@/test/fixtures";
import { chooseDay, chooseTime, expect, test } from "./support/world";

const START = inDays(9, "09:00");

test("bei Krankheit übernimmt jemand anderes aus dem Team", async ({ page, world }) => {
  const [anna, ben, cem] = world.hosts;
  const { slug } = await world.eventType({ title: "Beratung" });
  const workshop = await world.eventType({ title: "Workshop", hosts: { create: { userId: cem.id } } });
  const { email, booking } = await world.book(page, slug, "Kim", START);
  await world.book(page, workshop.slug, "Mia", START);

  await world.signIn(page);
  await page.goto("/dashboard/team");
  await page.getByRole("listitem").filter({ hasText: anna.email! }).getByRole("link", { name: "1 kommender Termin" }).click();
  await page.getByRole("button", { name: /Weitere Aktionen: Beratung mit Kim/ }).click();
  await page.getByRole("link", { name: "Im Team übergeben" }).click();
  await expect(page.getByRole("heading", { name: "Termin übergeben" })).toBeVisible();
  const choice = (person: User) => page.getByRole("radio", { name: person.name! });
  await expect(choice(cem)).toBeDisabled();
  await expect(choice(cem)).toHaveAccessibleName(/Hat zu dieser Zeit schon etwas vor/);
  await choice(ben).check();
  await page.getByLabel(/^Nachricht dazu/).fill("Kennt die Akte schon");
  await page.getByRole("button", { name: "Termin übergeben" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Der Termin ist übergeben" })).toBeVisible();
  await expect(page.getByText(`Beratung · bei ${ben.name}`)).toBeVisible();

  // Der Eintrag wechselt den Kalender, und alle wissen Bescheid
  expect(await world.calendar(anna)).toEqual([]);
  expect(await world.calendar(ben)).toEqual([expect.objectContaining({ summary: `Beratung: ${world.org.name} und Kim (DE)` })]);
  const news = (await world.mails(email, 2))[1];
  expect(news).toContain(`${ben.name} übernimmt ihn für ${anna.name}`);
  expect(news).not.toContain("Akte");
  expect((await world.mails(ben.email!)).at(-1)).toContain("Kennt die Akte schon");

  // Der Link des Kunden gilt weiter. Verschiebt er, bleibt er bei der neuen Person.
  await page.goto(`/booking/${booking.manageToken}`);
  await expect(page.getByText(ben.name!).first()).toBeVisible();
  await page.getByRole("link", { name: "Termin verschieben" }).click();
  await chooseDay(page);
  await chooseTime(page);
  await page.getByRole("button", { name: "Termin verschieben" }).click();
  await expect(page.getByRole("heading", { name: "Der Termin ist verschoben" })).toBeVisible();
  expect(await db.booking.findMany({ where: { rescheduledFromId: booking.id } })).toEqual([expect.objectContaining({ hostId: ben.id, status: "CONFIRMED" })]);
});

test("hat niemand Zeit, lässt sich der Termin stattdessen verschieben", async ({ page, world }) => {
  const [, ben, cem] = world.hosts;
  const { slug } = await world.eventType({ title: "Beratung" });
  const { booking } = await world.book(page, slug, "Kim", START);
  for (const [name, host] of [["Mia", ben], ["Noah", cem]] as const) {
    const { slug: own } = await world.eventType({ hosts: { create: { userId: host.id } } });
    await world.book(page, own, name, START);
  }
  await world.signIn(page);
  await page.goto(`/dashboard/bookings/${booking.id}/uebergeben`);
  await expect(page.getByText("Zu dieser Zeit kann niemand übernehmen")).toBeVisible();
  await expect(page.getByRole("button", { name: "Termin übergeben" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Termin verschieben" })).toHaveAttribute("href", `/dashboard/bookings/${booking.id}/verschieben`);
});

test.describe("fremde Termine", () => {
  test.use({ expectedErrors: /404/ });

  test("Mitglieder übergeben nur die eigenen", async ({ page, world }) => {
    const [, ben] = world.hosts;
    const { slug } = await world.eventType({ title: "Beratung" });
    const { slug: own } = await world.eventType({ title: "Workshop", hosts: { create: { userId: ben.id } } });
    const { booking } = await world.book(page, slug, "Kim", START);
    const { booking: mine } = await world.book(page, own, "Mia", inDays(9, "10:00"));
    await world.signIn(page, ben);
    await page.goto(`/dashboard/bookings/${booking.id}/uebergeben`);
    await expect(page.getByRole("heading", { name: "Termin übergeben" })).toHaveCount(0);
    await page.goto(`/dashboard/bookings/${mine.id}/uebergeben`);
    await expect(page.getByText(/Workshop mit Mia .* bisher bei dir/)).toBeVisible();
    await expect(page.getByRole("radio")).toHaveCount(2);
  });
});
