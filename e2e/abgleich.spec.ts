import { db } from "@/lib/db";
import { inDays } from "@/test/fixtures";
import { expect, loginAs, test } from "./support/world";

test("im Kalender verschoben: Die neue Zeit gilt, und der Kunde erfährt davon", async ({ page, world }) => {
  const { slug } = await world.eventType({ title: "Beratung" });
  const [host] = world.hosts;
  const { email, booking } = await world.book(page, slug, "Kim", inDays(9, "09:00"));
  await world.changeCalendar(host, booking.googleEventId!, inDays(10, "13:30"));
  await world.syncCalendars();

  const [, news] = await world.mails(email, 2);
  const time = inDays(10, "13:30").toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" });
  expect(news).toContain("Der Termin ist verschoben");
  expect(news).toContain(`um ${time}`);
  await page.goto(`/booking/${booking.manageToken}`);
  await expect(page.getByText(time).first()).toBeVisible();
  // Noch ein Durchlauf ändert nichts mehr
  await world.syncCalendars();
  expect(await world.mails(email)).toHaveLength(2);
});

test("im Kalender gelöscht: Der Gastgeber entscheidet, was gilt", async ({ page, world }) => {
  const { slug } = await world.eventType({ title: "Beratung" });
  const [host] = world.hosts;
  const people = [];
  for (const [i, name] of ["Anton", "Berta", "Cem"].entries()) people.push(await world.book(page, slug, name, inDays(9 + i, "09:00")));
  const [anton, berta, cem] = people;
  for (const { booking } of people) await world.changeCalendar(host, booking.googleEventId!);
  await world.syncCalendars();
  // Von selbst abgesagt wird nichts
  for (const { email } of people) expect(await world.mails(email)).toHaveLength(1);

  await world.signIn(page);
  await page.goto("/dashboard");
  const section = page.locator("section", { has: page.getByRole("heading", { name: "Steht nicht mehr in deinem Kalender" }) });
  await expect(section.getByText("im Kalender gelöscht")).toHaveCount(3);

  await section.getByRole("button", { name: "Termin absagen" }).first().click();
  await page.getByLabel(/^Grund/).fill("Ich bin krank");
  await page.getByRole("dialog").getByRole("button", { name: "Termin absagen" }).click();
  await expect(section.getByText("im Kalender gelöscht")).toHaveCount(2);
  expect((await world.mails(anton.email, 2)).at(-1)).toContain("Ich bin krank");

  await section.getByRole("button", { name: "Wieder eintragen" }).first().click();
  await expect(section.getByText("im Kalender gelöscht")).toHaveCount(1);
  expect(await world.calendar(host)).toEqual([expect.objectContaining({ summary: `Beratung: ${world.org.name} und Berta (DE)` })]);
  expect((await world.mails(berta.email, 2)).at(-1)).toContain("findet wie geplant statt");

  await section.getByRole("button", { name: "Findet trotzdem statt" }).click();
  await expect(section).toHaveCount(0);
  await expect(page.getByText("Cem", { exact: true })).toBeVisible();
  await world.syncCalendars();
  await page.reload();
  await expect(section).toHaveCount(0);
  expect(await world.mails(cem.email)).toHaveLength(1);
});

test("vom Kunden im Kalender abgesagt: Der Gastgeber entscheidet, was gilt", async ({ page, world }) => {
  const { slug } = await world.eventType({ title: "Beratung" });
  const [host] = world.hosts;
  const anton = await world.book(page, slug, "Anton", inDays(9, "09:00"));
  const berta = await world.book(page, slug, "Berta", inDays(10, "09:00"));
  for (const { booking, email } of [anton, berta]) await world.declineInCalendar(host, booking.googleEventId!, email);
  await world.syncCalendars();
  // Von selbst abgesagt wird nichts
  for (const { email } of [anton, berta]) expect(await world.mails(email)).toHaveLength(1);

  await world.signIn(page);
  await page.goto("/dashboard");
  const section = page.locator("section", { has: page.getByRole("heading", { name: "Vom Kunden im Kalender abgesagt" }) });
  await expect(section.getByText("Anton hat im eigenen Kalender abgesagt")).toBeVisible();
  await expect(section.getByText("Berta hat im eigenen Kalender abgesagt")).toBeVisible();

  await section.getByRole("button", { name: "Termin absagen" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Termin absagen" }).click();
  await expect(section.getByText("Anton hat im eigenen Kalender abgesagt")).toHaveCount(0);
  await world.mails(anton.email, 2);
  expect(await world.calendar(host)).toEqual([expect.objectContaining({ summary: `Beratung: ${world.org.name} und Berta (DE)` })]);

  await page.goto(`/dashboard/bookings/${berta.booking.id}`);
  await page.getByRole("button", { name: "Findet trotzdem statt" }).click();
  await expect(page.getByText("vom Kunden im Kalender abgesagt")).toHaveCount(0);
  await world.syncCalendars();
  await page.goto("/dashboard");
  await expect(page.getByText("Berta", { exact: true })).toBeVisible();
  await expect(section).toHaveCount(0);
  expect(await world.mails(berta.email)).toHaveLength(1);
});

test("auch bei Outlook fallen Änderungen auf", async ({ page, world }) => {
  const { slug } = await world.eventType({ title: "Beratung" });
  const outlook = { sub: `outlook-${world.org.slug}`, email: world.address("outlook"), name: "Outlook" };
  await world.signIn(page);
  await page.goto("/dashboard/availability");
  await loginAs(page, outlook);
  await page.getByRole("button", { name: "Outlook verbinden" }).click();
  await expect(page.getByRole("region", { name: outlook.email })).toBeVisible();
  const account = await db.account.findFirstOrThrow({ where: { userId: world.hosts[0].id, provider: "microsoft-entra-id" } });
  await db.user.update({ where: { id: world.hosts[0].id }, data: { targetAccountId: account.providerAccountId, targetCalendarId: "primary" } });

  const moved = await world.book(page, slug, "Kim", inDays(9, "09:00"));
  const gone = await world.book(page, slug, "Mia", inDays(9, "10:00"));
  expect(moved.booking.calendarProvider).toBe("microsoft");
  await world.changeCalendar(outlook.sub, moved.booking.googleEventId!, inDays(10, "13:30"));
  await world.changeCalendar(outlook.sub, gone.booking.googleEventId!);
  const declined = await world.book(page, slug, "Ole", inDays(10, "09:00"));
  await world.declineInCalendar(outlook.sub, declined.booking.googleEventId!, declined.email);
  await world.syncCalendars();
  expect((await world.mails(moved.email, 2)).at(-1)).toContain("Der Termin ist verschoben");
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Steht nicht mehr in deinem Kalender" })).toBeVisible();
  await expect(page.getByText("im Kalender gelöscht").first()).toBeVisible();
  await expect(page.getByText("Ole hat im eigenen Kalender abgesagt")).toBeVisible();
});
