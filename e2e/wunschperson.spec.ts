import { db } from "@/lib/db";
import { ALWAYS } from "@/test/fixtures";
import { chooseDay, chooseTime, chosenDay, dayButton, expect, fillContact, openBeforeScripts, test, type World } from "./support/world";

const NAMES = ["Anna Sommer", "Ben Krüger", "Clara Voß"];
/** Drei Personen mit richtigen Namen. Ben arbeitet nur vormittags. */
async function team(world: World, data: Parameters<World["eventType"]>[0] = {}) {
  const [anna, ben, clara] = world.hosts;
  await Promise.all(world.hosts.map(({ id }, i) => db.user.update({ where: { id }, data: { name: NAMES[i] } })));
  const mornings = Object.fromEntries(Object.keys(ALWAYS).map((day) => [day, [{ start: "08:00", end: "10:00" }]]));
  await db.schedule.update({ where: { userId: ben.id }, data: { weekly: mornings } });
  const type = await world.eventType({ mode: "ROUND_ROBIN", hostChoice: true, ...data });
  return { type, path: `/${world.org.slug}/${type.slug}`, anna, ben, clara };
}
const bookingOf = (world: World) => db.booking.findFirstOrThrow({ where: { organizationId: world.org.id, status: { in: ["CONFIRMED", "PENDING"] } } });

test("Kunden suchen sich aus, bei wem der Termin ist, und können später wechseln", async ({ page, world }) => {
  const { path, ben, clara } = await team(world);
  await page.goto(path);
  const who = page.getByRole("group", { name: "Bei wem?" });
  const [times, stub] = [page.locator(".slot-btn"), page.locator(".booking-stub")];
  await expect(who.getByRole("radio")).toHaveCount(4);
  await expect(who.getByRole("radio", { name: "Egal" })).toBeChecked();
  await expect(stub).toContainText("Anna Sommer, Ben Krüger oder Clara Voß");
  await chooseDay(page);
  const day = await chosenDay(page);
  const everyone = await times.count();

  // Ohne neue Abfrage und am selben Tag: nur noch Zeiten dieser Person
  await page.route("**/api/slots**", (route) => route.abort());
  await who.getByRole("radio", { name: "Ben Krüger" }).check();
  await expect(times).toHaveCount(7);
  expect(everyone).toBeGreaterThan(20);
  await expect(dayButton(page, day)).toHaveClass(/is-selected/);
  await expect(stub).toContainText("Ben Krüger");
  await expect(stub).not.toContainText("Anna Sommer");
  await page.unroute("**/api/slots**");
  await chooseTime(page);
  await fillContact(page, "Erika Beispiel", world.address("erika"));
  await page.getByRole("button", { name: "Termin buchen" }).click();
  await expect(page.getByRole("heading", { name: "Der Termin steht" })).toBeVisible();
  await expect(page.getByText("Er ist bei Ben Krüger.")).toBeVisible();
  const booking = await bookingOf(world);
  expect(booking).toMatchObject({ hostId: ben.id, hostWished: true });
  expect((await world.calendar(ben)).length).toBe(1);

  // Beim Verschieben steht die Person schon da, eine andere geht auch
  await page.goto(`/booking/${booking.manageToken}/verschieben`);
  await expect(who.getByRole("radio", { name: "Ben Krüger" })).toBeChecked();
  await who.getByRole("radio", { name: "Clara Voß" }).check();
  await chooseDay(page, 4);
  await chooseTime(page);
  await expect(stub).toContainText("Clara Voß");
  await page.getByRole("button", { name: "Termin verschieben" }).click();
  await expect(page.getByRole("heading", { name: "Der Termin ist verschoben" })).toBeVisible();
  await expect(page.getByText("Er ist bei Clara Voß.")).toBeVisible();
  expect(await bookingOf(world)).toMatchObject({ hostId: clara.id, hostWished: true });
});

test("Wem es egal ist, der erfährt nach der Buchung, zu wem er kommt", async ({ page, world }) => {
  const { path, anna, ben, clara } = await team(world);
  await page.goto(path);
  await chooseDay(page);
  await chooseTime(page);
  await fillContact(page, "Erika Beispiel", world.address("erika"));
  await page.getByRole("button", { name: "Termin buchen" }).click();
  const { hostId, hostWished } = await expect.poll(() => db.booking.count({ where: { organizationId: world.org.id } })).toBe(1).then(() => bookingOf(world));
  expect(hostWished).toBe(false);
  const name = NAMES[[anna, ben, clara].findIndex((h) => h.id === hostId)];
  await expect(page.getByText(`Er ist bei ${name}.`)).toBeVisible();
  await expect(page.locator(".booking-stub")).toContainText(name);
});

test("Ein persönlicher Link wählt die Person vor, auch in der anderen Sprache und eingebettet", async ({ page, world }) => {
  const { path } = await team(world);
  await db.organization.update({ where: { id: world.org.id }, data: { language: null } });
  await page.goto(`${path}?host=clara-voss`);
  await expect(page.getByRole("radio", { name: "Clara Voß" })).toBeChecked();
  await expect(page.locator(".booking-stub")).toContainText("Clara Voß");
  await page.getByRole("link", { name: "English" }).click();
  await expect(page.getByRole("group", { name: "With whom?" }).getByRole("radio", { name: "Clara Voß" })).toBeChecked();
  await page.goto(`/embed${path}?host=ben-krueger`);
  await expect(page.getByRole("radio", { name: "Ben Krüger" })).toBeChecked();
  // Wen es nicht gibt, zählt nicht
  await page.goto(`${path}?host=unbekannt`);
  await expect(page.getByRole("radio", { name: "Egal" })).toBeChecked();
});

test("Eine früh angeklickte Person zählt, noch bevor die Skripte geladen sind", async ({ page, world }) => {
  const { path } = await team(world);
  const finish = await openBeforeScripts(page, path);
  await page.locator(".pill", { hasText: "Ben Krüger" }).click();
  await finish();
  await expect(page.getByRole("radio", { name: "Ben Krüger" })).toBeChecked();
  await expect(page.locator(".booking-stub")).not.toContainText("Anna Sommer");
});

test("Hat die Person keine Zeit mehr, steht das da, und bei den anderen geht es weiter", async ({ page, world }) => {
  const { path, ben } = await team(world, { moreDurations: [60] });
  await db.schedule.update({ where: { userId: ben.id }, data: { weekly: {} } });
  await page.goto(`${path}?host=ben-krueger`);
  await expect(page.getByText(/Für 30 Minuten ist bei Ben Krüger in diesem Monat nichts mehr frei/)).toBeVisible();
  await page.getByRole("radio", { name: "Egal" }).check();
  await expect(page.locator(".slot-btn").first()).toBeVisible();
});

test("Inhaber schalten die Wahl ein und bekommen persönliche Links", async ({ page, world, context }) => {
  const { type, path } = await team(world, { hostChoice: false });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await world.signIn(page);
  await page.goto(`/dashboard/event-types/${type.id}`);
  const choice = page.getByRole("switch", { name: /Kunden können sich aussuchen, bei wem der Termin ist/ });
  await expect(choice).not.toBeChecked();
  await choice.check();
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Gespeichert" })).toBeVisible();
  await page.getByText("Persönliche Links", { exact: false }).click();
  await page.getByRole("listitem").filter({ hasText: "Clara Voß" }).getByRole("button", { name: "Kopieren" }).click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(new RegExp(`${path}\\?host=clara-voss$`));
  await page.goto(link);
  await expect(page.getByRole("radio", { name: "Clara Voß" })).toBeChecked();

  // Wo eine Person feststeht oder alle dabei sind, gibt es nichts auszusuchen
  await page.goto(`/dashboard/event-types/${type.id}`);
  await page.getByRole("radio", { name: /Alle zusammen/ }).check();
  await expect(choice).toHaveCount(0);
  await page.getByRole("radio", { name: /Reihum im Team/ }).check();
  await expect(choice).toBeChecked();
});

test("Das Team sieht, wen sich der Kunde ausgesucht hat", async ({ page, world }) => {
  const { path, clara } = await team(world);
  await page.goto(`${path}?host=ben-krueger`);
  await chooseDay(page);
  await chooseTime(page);
  await fillContact(page, "Erika Beispiel", world.address("erika"));
  await page.getByRole("button", { name: "Termin buchen" }).click();
  await expect(page.getByRole("heading", { name: "Der Termin steht" })).toBeVisible();
  const { id } = await bookingOf(world);
  await world.signIn(page);
  await page.goto(`/dashboard/bookings/${id}`);
  await expect(page.getByText("bei Ben Krüger, vom Kunden ausgesucht")).toBeVisible();
  // Verschiebt das Team, geht es um die Zeiten dieser Person. Ben arbeitet nur zwei Stunden am Tag.
  await page.goto(`/dashboard/bookings/${id}/verschieben`);
  await page.locator(".slot-btn").first().waitFor();
  expect(await page.locator(".slot-btn").count()).toBeLessThan(10);
  await page.goto(`/dashboard/bookings/${id}/uebergeben`);
  await expect(page.getByText("Diese Person hat sich der Kunde ausgesucht.")).toBeVisible();
  await page.getByRole("radio", { name: /Clara Voß/ }).check();
  await page.getByRole("button", { name: "Termin übergeben" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Der Termin ist übergeben" })).toBeVisible();
  expect(await bookingOf(world)).toMatchObject({ hostId: clara.id, hostWished: false });
});
