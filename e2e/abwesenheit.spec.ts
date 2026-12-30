import { db } from "@/lib/db";
import { ALWAYS, inDays } from "@/test/fixtures";
import { expect, test } from "./support/world";

const DAY = inDays(9, "12:00").toISOString().slice(0, 10);
const NEXT = inDays(10, "12:00").toISOString().slice(0, 10);

test("Urlaub: alle Termine auf einmal übergeben und absagen, neue Buchungen sperren", async ({ page, world }) => {
  const [anna, ben, cem] = world.hosts;
  const { slug } = await world.eventType({ title: "Beratung" });
  const kim = await world.book(page, slug, "Kim", inDays(9, "09:00"));
  const mia = await world.book(page, slug, "Mia", inDays(9, "13:00"));
  const paul = await world.book(page, slug, "Paul", inDays(10, "09:00"));
  // Cem ist um 9 Uhr schon vergeben
  const { slug: own } = await world.eventType({ hosts: { create: { userId: cem.id } } });
  await world.book(page, own, "Noah", inDays(9, "09:00"));

  await world.signIn(page);
  await page.goto("/dashboard/availability");
  await page.getByRole("link", { name: "Urlaub oder Krankheit" }).click();
  await page.getByLabel("Erster Tag").fill(DAY);
  await expect(page.getByLabel("Letzter Tag")).toHaveValue(DAY);
  await page.getByLabel("Letzter Tag").fill(NEXT);
  await page.getByRole("button", { name: "Termine zeigen" }).click();
  await expect(page.getByRole("heading", { name: /^Deine Termine vom/ })).toBeVisible();

  const choice = (name: string) => page.getByRole("combobox", { name: new RegExp(`${name}: Was soll passieren`) });
  await expect(choice("Kim")).toHaveValue(ben.id);
  await expect(choice("Kim").getByRole("option", { name: /Hat zu dieser Zeit schon etwas vor/ })).toBeDisabled();
  await page.getByLabel("Für alle Termine").selectOption({ label: "Noch nichts ändern" });
  await expect(page.getByRole("button", { name: "Zeitraum sperren" })).toBeVisible();
  await page.getByLabel("Für alle Termine").selectOption({ label: cem.name! });
  // Wo Cem nicht kann, bleibt es beim Vorschlag
  await expect(choice("Kim")).toHaveValue(ben.id);
  await expect(choice("Mia")).toHaveValue(cem.id);
  await choice("Paul").selectOption("absagen");
  await page.getByRole("button", { name: "2 übergeben und 1 absagen" }).click();
  const dialog = page.getByRole("dialog", { name: "2 übergeben und 1 absagen?" });
  await dialog.getByLabel(/Nachricht an die Vertretung/).fill("Akten im Schrank");
  await dialog.getByLabel(/Nachricht an Kunden/).fill("Ich bin im Urlaub");
  await dialog.getByRole("button", { name: "Übergeben und absagen" }).click();

  await expect(page.getByRole("status").filter({ hasText: "Neue Buchungen sind gesperrt. 2 Termine sind übergeben. Ein Termin ist abgesagt." })).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("In dieser Zeit hast du keine Termine.")).toBeVisible();
  await expect(page.getByText("Neue Buchungen mit dir sind in dieser Zeit gesperrt.")).toBeVisible();
  const now = (id: string) => db.booking.findUniqueOrThrow({ where: { id }, select: { hostId: true, status: true } });
  expect([await now(kim.booking.id), await now(mia.booking.id), await now(paul.booking.id)]).toEqual([
    { hostId: ben.id, status: "CONFIRMED" }, { hostId: cem.id, status: "CONFIRMED" }, { hostId: anna.id, status: "CANCELLED" },
  ]);
  expect((await world.mails(paul.email, 2)).at(-1)).toContain("Ich bin im Urlaub");
  expect((await world.mails(kim.email, 2)).at(-1)).toContain(`${ben.name} übernimmt ihn für ${anna.name}`);
  expect((await world.mails(cem.email!)).join()).toContain("Akten im Schrank");

  // Kunden sehen an diesen Tagen keine freien Zeiten mehr, bis die Sperre aufgehoben ist
  const free = async () => {
    const answer = await page.request.get(`/api/slots?${new URLSearchParams({ org: world.org.slug, event: slug, from: `${DAY}T00:00:00Z`, to: `${NEXT}T00:00:00Z` })}`);
    return (await answer.json()).starts.length > 0;
  };
  expect(await free()).toBe(false);
  await page.getByRole("button", { name: "Wieder freigeben" }).click();
  await expect(page.getByText("Neue Buchungen mit dir sind in dieser Zeit gesperrt.")).toHaveCount(0);
  await expect(page.getByRole("switch", { name: /Keine neuen Buchungen/ })).toBeChecked();
  expect(await free()).toBe(true);
});

test("Ist jemand krank, regeln Inhaber die Termine und die App erinnert an offene", async ({ page, world }) => {
  const [, ben] = world.hosts;
  const { slug } = await world.eventType({ title: "Beratung", hosts: { create: { userId: ben.id } } });
  await world.book(page, slug, "Kim", inDays(9, "09:00"));
  await db.schedule.update({ where: { userId: ben.id }, data: { weekly: ALWAYS, overrides: [{ date: DAY, intervals: [] }] } });

  // Ben sieht es auf der Startseite und bei seiner Verfügbarkeit
  await world.signIn(page, ben);
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: /^Du bist am .* nicht da$/ })).toBeVisible();
  await page.goto("/dashboard/availability");
  await expect(page.getByText("Du hast in dieser Zeit noch einen Termin.")).toBeVisible();
  await page.getByRole("link", { name: "Übergeben oder absagen" }).click();
  await expect(page.getByRole("heading", { name: /^Deine Termine am/ })).toBeVisible();
  await expect(page.getByLabel("Wer ist nicht da?")).toHaveCount(0);

  await world.signIn(page);
  await page.goto("/dashboard/team");
  await page.getByRole("button", { name: `Weitere Aktionen für ${ben.name}` }).click();
  await page.getByRole("link", { name: "Urlaub oder Krankheit" }).click();
  await expect(page.getByLabel("Wer ist nicht da?")).toHaveValue(ben.id);
  await page.getByRole("listitem").filter({ hasText: ben.name! }).getByRole("link", { name: "Ein Termin offen" }).click();
  await expect(page.getByRole("heading", { name: `Termine von ${ben.name} am` })).toBeVisible();
  await page.getByRole("button", { name: "Einen Termin übergeben" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Übergeben" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Ein Termin ist übergeben." })).toBeVisible();
  expect(await db.booking.findFirstOrThrow({ where: { organizationId: world.org.id } })).toMatchObject({ status: "CONFIRMED", hostId: expect.not.stringMatching(ben.id) });
});

test("Wer inzwischen etwas vorhat, übernimmt nicht. Der Termin bleibt mit dem Grund stehen", async ({ page, world }) => {
  const [anna, ben, cem] = world.hosts;
  const { slug } = await world.eventType({ title: "Beratung" });
  const { booking } = await world.book(page, slug, "Kim", inDays(9, "09:00"));
  await db.schedule.update({ where: { userId: cem.id }, data: { weekly: {} } });
  await world.signIn(page);
  await page.goto(`/dashboard/abwesenheit?von=${DAY}&bis=${DAY}`);
  const choice = page.getByRole("combobox", { name: /Kim: Was soll passieren/ });
  await expect(choice).toHaveValue(ben.id);

  const { slug: own } = await world.eventType({ hosts: { create: { userId: ben.id } } });
  await world.book(page, own, "Mia", inDays(9, "09:00"));
  await page.getByRole("button", { name: "Einen Termin übergeben" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Übergeben" }).click();
  await expect(page.getByRole("alert").filter({ hasText: `${ben.name} kann diesen Termin nicht übernehmen` })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(choice).toHaveValue("");
  await expect(page.getByText("Kein Vorschlag, denn regulär hat da niemand Zeit.")).toBeVisible();
  expect(await db.booking.findUniqueOrThrow({ where: { id: booking.id } })).toMatchObject({ hostId: anna.id, status: "CONFIRMED" });
});

test.describe("fremde Abwesenheiten", () => {
  test.use({ expectedErrors: /404/ });

  test("Mitglieder regeln nur ihre eigenen", async ({ page, world }) => {
    const [anna, ben] = world.hosts;
    await world.signIn(page, ben);
    expect((await page.goto(`/dashboard/abwesenheit?person=${anna.id}&von=${DAY}&bis=${DAY}`))!.status()).toBe(404);
    await page.goto(`/dashboard/abwesenheit?von=${DAY}&bis=${DAY}`);
    await expect(page.getByText("In dieser Zeit hast du keine Termine.")).toBeVisible();
    await page.getByRole("button", { name: "Zeitraum sperren" }).click();
    await expect(page.getByText("Neue Buchungen mit dir sind in dieser Zeit gesperrt.")).toBeVisible();
    expect(await db.schedule.findUniqueOrThrow({ where: { userId: ben.id } })).toMatchObject({ overrides: [{ date: DAY, intervals: [] }] });
  });
});
