import { db } from "@/lib/db";
import { mondayOf } from "@/lib/calendarGrid";
import { ALWAYS, inDays } from "@/test/fixtures";
import { expect, test, type World } from "./support/world";

/** Eine Woche, die noch vor uns liegt. Die App zeigt Zeiten in der Zeitzone der angemeldeten Person, hier UTC. */
const MONDAY = mondayOf(inDays(14, "12:00").toISOString().slice(0, 10));
const at = (weekday: number, time: string) => {
  const day = new Date(`${MONDAY}T${time}:00Z`);
  day.setUTCDate(day.getUTCDate() + weekday - 1);
  return day;
};

async function appointment(world: World, eventTypeId: string, name: string, start: Date, minutes = 60, more: object = {}) {
  return db.booking.create({
    data: {
      organizationId: world.org.id, eventTypeId, hostId: world.hosts[0].id, startTime: start, endTime: new Date(start.getTime() + minutes * 60_000), notes: "Bringt Pläne mit",
      attendees: { create: { name, email: world.address(name.toLowerCase()) } }, ...more,
    },
  });
}

test("Woche im Team und für eine Person, mit eigener Seite für jeden Termin", async ({ page, world, isMobile }) => {
  const [anna, ben] = world.hosts;
  const type = await world.eventType({ title: "Beratung" });
  const booking = await appointment(world, type.id, "Kim", at(2, "10:00"));
  await appointment(world, type.id, "Mia", at(2, "13:00"), 60, { hostId: ben.id });
  await appointment(world, type.id, "Paul", at(3, "13:00"), 60, { status: "PENDING", approvalToken: `antwort-${world.org.slug}` });
  await db.schedule.update({ where: { userId: anna.id }, data: { overrides: [{ date: at(4, "00:00").toISOString().slice(0, 10), intervals: [] }] } });

  await world.signIn(page);
  await page.goto("/dashboard/bookings");
  await page.getByRole("link", { name: "Woche", exact: true }).click();
  await expect(page).toHaveURL(/zeit=woche/);
  await page.goto(`/dashboard/bookings?zeit=woche&ab=${MONDAY}`);
  const entry = (name: string) => page.getByRole("link", { name: new RegExp(name) });
  await expect(entry("Kim")).toBeVisible();
  await expect(entry("Mia")).toBeVisible();
  await expect(entry("Paul.*noch nicht bestätigt")).toBeVisible();
  await expect(page.getByText("Nicht da", { exact: true })).toBeVisible();

  // Nur noch eine Person
  await page.getByLabel("Gastgeber").selectOption(anna.id);
  await expect(page).toHaveURL(new RegExp(`host=${anna.id}`));
  await expect(entry("Kim")).toBeVisible();
  await expect(entry("Mia")).toHaveCount(0);
  await page.getByRole("link", { name: "Woche danach" }).click();
  await expect(entry("Kim")).toHaveCount(0);
  await page.getByRole("link", { name: "Woche davor" }).click();
  await entry("Kim").click();

  await expect(page).toHaveURL(`/dashboard/bookings/${booking.id}`);
  await expect(page.getByRole("heading", { level: 1, name: "Kim" })).toBeVisible();
  await expect(page.getByText(`Beratung bei ${anna.name}`)).toBeVisible();
  await expect(page.getByText("Bringt Pläne mit")).toBeVisible();
  await expect(page.getByRole("link", { name: "Verschieben", exact: true })).toHaveAttribute("href", `/dashboard/bookings/${booking.id}/verschieben`);
  await page.getByRole("link", { name: "In der Woche zeigen" }).click();
  await expect(entry("Kim")).toBeVisible();

  // Ein Klick in die freie Zeit trägt dort einen Termin ein. Auf dem Handy gibt es dafür den Knopf oben.
  if (isMobile) return;
  const monday = page.locator(".week-free").first();
  const box = (await monday.boundingBox())!;
  await monday.hover({ position: { x: box.width / 2, y: box.height / 2 } });
  await page.locator(".week-ghost").click();
  await expect(page).toHaveURL(/\/dashboard\/bookings\/neu\?/);
  await expect(page.getByLabel("Meeting-Typ")).toHaveValue(type.slug);
  const day = at(1, "12:00").getUTCDate();
  await expect(page.getByText(new RegExp(`Montag, ${day}\\. .*bis \\d\\d:\\d\\d Uhr`))).toBeVisible();
  // Auch der Kalender dahinter öffnet sich an diesem Tag
  await page.getByRole("button", { name: "Andere Zeit wählen" }).click();
  await expect(page.locator(".day-btn.is-selected")).toHaveText(String(day));
});

test("Mitglieder sehen in der Woche nur, was sie sehen dürfen", async ({ page, world }) => {
  const [anna, ben] = world.hosts;
  const type = await world.eventType({ title: "Beratung" });
  const booking = await appointment(world, type.id, "Kim", at(2, "10:00"));
  await appointment(world, type.id, "Mia", at(2, "13:00"), 60, { hostId: ben.id });
  await world.signIn(page, ben);
  await page.goto(`/dashboard/bookings?zeit=woche&ab=${MONDAY}&host=${anna.id}`);
  await expect(page.getByRole("link", { name: /Kim/ })).toBeVisible();

  await db.organization.update({ where: { id: world.org.id }, data: { membersSeeAll: false } });
  await page.goto(`/dashboard/bookings?zeit=woche&ab=${MONDAY}&host=${anna.id}`);
  await expect(page.getByRole("link", { name: /Mia/ })).toBeVisible();
  await expect(page.getByText("Kim")).toHaveCount(0);
  expect((await page.request.get(`/dashboard/bookings/${booking.id}`)).status()).toBe(404);
});

test("Verschobene Termine verweisen aufeinander", async ({ page, world }) => {
  const type = await world.eventType({ title: "Beratung" });
  const before = await appointment(world, type.id, "Kim", at(2, "10:00"), 60, { status: "CANCELLED" });
  const after = await appointment(world, type.id, "Kim", at(3, "11:00"), 60, { rescheduledFromId: before.id });
  await world.signIn(page);
  await page.goto(`/dashboard/bookings/${before.id}`);
  await expect(page.getByText("Verschoben auf")).toBeVisible();
  await page.getByRole("link", { name: /11:00/ }).click();
  await expect(page).toHaveURL(`/dashboard/bookings/${after.id}`);
  await expect(page.getByText("Verschoben, vorher")).toBeVisible();
});

test("Was sonst im Kalender steht, ist in der eigenen Woche zu sehen", async ({ page, world }) => {
  await db.schedule.update({ where: { userId: world.hosts[0].id }, data: { weekly: ALWAYS } });
  await world.signIn(page);
  await page.goto(`/dashboard/bookings?zeit=woche&ab=${MONDAY}&host=${world.hosts[0].id}`);
  // Im simulierten Kalender ist jeden Tag um 11 Uhr etwas
  await expect(page.locator(".week-busy").first()).toBeAttached();
  await expect(page.locator(".week-busy").first()).toContainText("Im Kalender belegt");
});
