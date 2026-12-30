import type { Page } from "@playwright/test";
import { formatDay } from "@/lib/calendarGrid";
import { db } from "@/lib/db";
import { ALWAYS, inDays } from "@/test/fixtures";
import { chooseDay, chooseTime, dayButton, expect, fillContact, test, type World } from "./support/world";

const times = (page: Page) => page.locator(".slot-btn");
/** Text einer Mail oder ihres Anhangs. Der Kalendereintrag hängt als Base64 an. */
const attachment = (mail: string) => Buffer.from(mail.split(/filename="?termin\.ics"?/)[1]?.split(/\r?\n\r?\n/)[1] ?? "", "base64").toString();
/** Das Team arbeitet im Test in Weltzeit, die Kunden in Berlin */
const inBerlin = (date: Date) => new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" }).format(date);
const seat = (world: World, name: string) => db.booking.findFirstOrThrow({ where: { organizationId: world.org.id, attendees: { some: { name } } }, orderBy: { createdAt: "desc" } });

test("Einen Kurs einrichten, danach buchen zwei Kunden dieselbe Stunde", async ({ page, world }) => {
  const [host] = world.hosts;
  await world.signIn(page);
  await page.goto("/dashboard/event-types/new");
  await page.getByLabel("Titel", { exact: true }).fill("Yoga am Morgen");
  await expect(page.getByLabel("Plätze pro Termin")).toHaveCount(0);
  await page.getByRole("radio", { name: "Eine Gruppe" }).check();
  await page.getByLabel("Plätze pro Termin").fill("3");
  // Was für alle gleich sein muss, steht nicht mehr zur Wahl
  await expect(page.getByLabel("Kunden wählen die Dauer selbst")).toHaveCount(0);
  await expect(page.getByLabel("Jeden Termin erst bestätigen")).toBeHidden();
  await expect(page.getByLabel("Andere Zeiten aushandeln")).toBeHidden();
  await page.getByRole("button", { name: "Meeting-Typ anlegen" }).click();
  await expect(page.getByText("Gruppe, 3 Plätze")).toBeVisible();

  await page.goto(`/${world.org.slug}`);
  await page.getByRole("link", { name: "Yoga am Morgen Gruppentermin mit 3 Plätzen" }).click();
  await expect(page.locator(".booking-stub").getByText("Gruppentermin mit 3 Plätzen")).toBeVisible();
  await chooseDay(page);
  await expect(times(page).nth(4)).toContainText("3 Plätze frei");
  const time = (await times(page).nth(4).textContent())!.slice(0, 5);
  await times(page).nth(4).click();
  await fillContact(page, "Erika Beispiel", world.address("erika"));
  await page.getByRole("button", { name: "Termin buchen" }).click();
  await expect(page.getByRole("heading", { name: "Der Termin steht" })).toBeVisible();
  await expect(page.getByText("Eine E-Mail mit allen Infos ist unterwegs.")).toBeVisible();

  // Die Zeit bleibt offen, und mitbringen lässt sich nur, wer noch Platz hat
  await page.goto(`/${world.org.slug}/yoga-am-morgen`);
  await chooseDay(page);
  await expect(times(page).filter({ hasText: time })).toContainText("2 Plätze frei");
  await chooseTime(page, time);
  await fillContact(page, "Paul Muster", world.address("paul"));
  await page.getByRole("button", { name: "Kollegen einladen" }).click();
  await expect(page.getByText("Jede Person belegt einen Platz")).toBeVisible();
  await page.getByLabel("Name Kollege 1").fill("Ida");
  await page.getByLabel("E-Mail Kollege 1").fill(world.address("ida"));
  await expect(page.getByRole("button", { name: /Kollegen einladen|Weitere/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Termin buchen" }).click();
  await expect(page.getByText("Eine E-Mail mit allen Infos ist unterwegs, auch an Ida.")).toBeVisible();

  await page.goto(`/${world.org.slug}/yoga-am-morgen`);
  await chooseDay(page);
  await times(page).first().waitFor();
  await expect(times(page).filter({ hasText: time })).toHaveCount(0);

  // Ein Eintrag für alle, und niemand erfährt von den anderen
  await expect.poll(async () => (await world.calendar(host)).map((e) => e.summary)).toEqual(["Yoga am Morgen (3 von 3)"]);
  expect((await world.calendar(host))[0].attendees ?? []).toEqual([]);
  const [mail] = await world.mails(world.address("erika"));
  expect(attachment(mail)).toContain("SUMMARY:Yoga am Morgen");
  expect(mail + attachment(mail)).not.toMatch(/Paul|paul-|Ida/);
  const [notice] = (await world.mails(host.email!, 2)).slice(-1);
  expect(notice).toContain("3 von 3");
});

test("Alle Teilnehmer sehen, jemanden eintragen, verschieben und absagen", async ({ page, world }) => {
  const [host] = world.hosts;
  const type = await world.eventType({ title: "Töpferkurs", seats: 5, durationMin: 60, slotStepMin: 60 });
  const start = inDays(6, "09:00");
  const [erika, paul] = [await world.book(page, type.slug, "Erika", start), await world.book(page, type.slug, "Paul", start)];
  expect(erika.booking.groupId).toBe(paul.booking.groupId);
  await world.signIn(page);

  await page.goto("/dashboard/bookings");
  await expect(page.getByText("2 von 5 Plätzen belegt")).toHaveCount(1);
  await page.getByRole("link", { name: "Töpferkurs" }).click();
  await expect(page.getByRole("heading", { name: "Töpferkurs", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: erika.email })).toBeVisible();
  await expect(page.getByRole("link", { name: paul.email })).toBeVisible();
  const all = await page.getByRole("link", { name: "Allen schreiben" }).getAttribute("href");
  expect(decodeURIComponent(all!)).toContain(`?bcc=${erika.email},${paul.email}&subject=Töpferkurs am `);

  // Wer anruft, bekommt den nächsten Platz. Die Zeit steht schon fest.
  await page.getByRole("link", { name: "Teilnehmer eintragen" }).click();
  await expect(page.getByText("09:00 bis 10:00 Uhr")).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill("Karla Kunde");
  await page.getByRole("button", { name: "Termin eintragen" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Karla Kunde hat jetzt einen Platz bei Töpferkurs" })).toBeVisible();
  await expect(page.getByText("3 von 5 Plätzen belegt")).toBeVisible();

  // Ein Platz wird frei, die anderen merken davon nichts
  await page.getByRole("button", { name: /Weitere Aktionen: Töpferkurs mit Paul/ }).click();
  await page.getByRole("button", { name: "Platz absagen" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Platz absagen" }).click();
  await expect(page.getByText("2 von 5 Plätzen belegt")).toBeVisible();
  expect((await world.mails(paul.email, 2)).at(-1)).toContain("abgesagt");
  await page.getByText("Eine Absage").click();
  await expect(page.getByRole("link", { name: paul.email })).toBeVisible();

  await page.getByRole("button", { name: "Weitere Aktionen: Töpferkurs am" }).click();
  await page.getByRole("link", { name: "Für alle verschieben" }).click();
  await expect(page.getByText("Alle Teilnehmer bekommen eine E-Mail mit der neuen Zeit")).toBeVisible();
  await expect(page.getByText("Von Karla Kunde ist keine E-Mail-Adresse gespeichert. Sag selbst Bescheid.")).toBeVisible();
  await chooseDay(page);
  const time = (await chooseTime(page)).slice(0, 5);
  await page.getByRole("button", { name: "Für alle verschieben" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Der Termin ist für alle verschoben." })).toBeVisible();
  await expect(page.getByText(`${time} bis`)).toBeVisible();
  const [mails, entries] = [await world.mails(erika.email, 2), await world.calendar(host)];
  expect(mails).toHaveLength(2);
  expect(entries).toHaveLength(1);
  expect(entries[0].start.dateTime).toContain(`T${time}`);
  expect(mails[1]).toContain(inBerlin(new Date(entries[0].start.dateTime)));

  await page.getByRole("button", { name: "Weitere Aktionen: Töpferkurs am" }).click();
  await page.getByRole("button", { name: "Für alle absagen" }).click();
  await page.getByLabel(/Grund/).fill("Der Ofen ist kaputt");
  await page.getByRole("dialog").getByRole("button", { name: "Für alle absagen" }).click();
  await expect(page.getByText("Zu diesem Termin kommt niemand mehr.")).toBeVisible();
  expect((await world.mails(erika.email, 3)).at(-1)).toContain("Der Ofen ist kaputt");
  await expect.poll(() => world.calendar(host)).toEqual([]);
});

test("Kunde verlegt den eigenen Platz in einen anderen Kurs und sagt dort ab", async ({ page, world }) => {
  const [host] = world.hosts;
  const type = await world.eventType({ title: "Kochkurs", seats: 4, showSeats: false, durationMin: 60, slotStepMin: 60, hours: { enabled: true, beyond: false, weekly: Object.fromEntries(Object.keys(ALWAYS).map((day) => [day, [{ start: "08:00", end: "10:00" }]])) } });
  const [first, second] = [inDays(9, "08:00"), inDays(9, "09:00")];
  const erika = await world.book(page, type.slug, "Erika", first);
  await world.book(page, type.slug, "Paul", first);
  await world.book(page, type.slug, "Ida", second);

  await page.goto(`/${world.org.slug}/${type.slug}`);
  await expect(page.getByText("Gruppentermin", { exact: true })).toBeVisible();
  await times(page).first().waitFor();
  await expect(page.getByText(/Plätze? frei/)).toHaveCount(0);

  await page.goto(`/booking/${erika.booking.manageToken}/verschieben`);
  await times(page).first().waitFor();
  const day = dayButton(page, formatDay(second.toISOString().slice(0, 10), "de-DE"));
  if (!(await day.count())) await page.getByRole("button", { name: "Nächster Monat" }).click();
  await day.click();
  await chooseTime(page, inBerlin(second));
  await expect(page.getByText("Der bisherige Platz wird danach automatisch frei.")).toBeVisible();
  await page.getByRole("button", { name: "Termin verschieben" }).click();
  await expect(page.getByRole("heading", { name: "Der Termin ist verschoben" })).toBeVisible();
  const [moved, ida] = [await seat(world, "Erika"), await seat(world, "Ida")];
  expect(moved.groupId).toBe(ida.groupId);
  await expect.poll(async () => (await world.calendar(host)).map((e) => e.summary).sort()).toEqual(["Kochkurs (1 von 4)", "Kochkurs (2 von 4)"]);

  await page.goto(`/booking/${moved.manageToken}`);
  await page.getByRole("button", { name: "Termin absagen" }).click();
  await page.getByRole("button", { name: "Ja, absagen" }).click();
  await expect(page.getByText("Dieser Termin wurde abgesagt")).toBeVisible();
  await expect.poll(async () => (await world.calendar(host)).map((e) => e.summary)).toEqual(["Kochkurs (1 von 4)", "Kochkurs (1 von 4)"]);
  expect((await world.mails(world.address("ida"))).length).toBe(1);
});

test.describe("Inzwischen fast voll", () => {
  // Die Antwort 409 steht auch in der Konsole
  test.use({ expectedErrors: /409/ });

  test("Kunde meldet weniger Personen an und bucht trotzdem", async ({ page, world }) => {
    const type = await world.eventType({ title: "Führung", seats: 3, durationMin: 60, slotStepMin: 60, maxGuests: 5 });
    await page.goto(`/${world.org.slug}/${type.slug}`);
    await chooseDay(page);
    await chooseTime(page);
    await fillContact(page, "Erika Beispiel", world.address("erika"));
    await page.getByRole("button", { name: "Kollegen einladen" }).click();
    await page.getByRole("button", { name: "Weitere Person" }).click();
    await page.getByLabel("E-Mail Kollege 1").fill(world.address("ida"));
    await page.getByLabel("E-Mail Kollege 2").fill(world.address("ole"));
    // Mehr als drei Plätze gibt es nicht
    await expect(page.getByRole("button", { name: "Weitere Person" })).toHaveCount(0);

    // In diesem Moment kommt jemand zuvor
    await page.route(/\/api\/bookings\b/, async (route) => {
      const { start } = route.request().postDataJSON() as { start: string };
      await world.book(page, type.slug, "Paul", new Date(start));
      await route.continue();
    }, { times: 1 });
    await page.getByRole("button", { name: "Termin buchen" }).click();
    await expect(page.getByText("So viele Plätze sind zu dieser Zeit nicht mehr frei.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Termin buchen" })).toBeDisabled();
    await page.getByRole("button", { name: "Kollege 2 entfernen" }).click();
    await page.getByRole("button", { name: "Termin buchen" }).click();
    await expect(page.getByRole("heading", { name: "Der Termin steht" })).toBeVisible();
    const [erika, paul] = [await seat(world, "Erika Beispiel"), await seat(world, "Paul")];
    expect(erika.groupId).toBe(paul.groupId);
  });
});
