import { db } from "@/lib/db";
import { chooseDay, chooseTime, expect, test } from "./support/world";

const RULES = { enabled: true, extendedStart: "05:00", extendedEnd: "22:00", approval: "outside" };
/** Werktags von 10 bis 17 Uhr, damit es Zeiten gibt, die freigegeben werden müssen */
const OFFICE = Object.fromEntries(["1", "2", "3", "4", "5"].map((day) => [day, [{ start: "10:00", end: "17:00" }]]));

test("Passende Zeit im Chat finden und buchen", async ({ page, world }) => {
  await db.organization.update({ where: { id: world.org.id }, data: { privacyUrl: "https://example.com/datenschutz" } });
  const type = await world.eventType({ negotiation: RULES });
  await page.goto(`/${world.org.slug}/${type.slug}?name=Erika%20Beispiel&email=${world.address("erika")}`);
  await page.getByRole("button", { name: "Sagen Sie uns, wann es Ihnen passt" }).click();
  await expect(page.getByLabel("Name")).toHaveValue("Erika Beispiel");
  await expect(page.getByText("Hier antwortet eine KI, kein Mensch.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Datenschutzerklärung" })).toHaveAttribute("href", "https://example.com/datenschutz");
  await page.getByLabel("Wann passt es Ihnen?").fill("Nächste Woche vormittags");
  await page.getByRole("button", { name: "Nachricht senden" }).click();
  const chat = page.getByRole("log", { name: "Gespräch" });
  await expect(chat.getByText("Diese Zeiten sind frei:")).toBeVisible();
  await expect(chat.getByText("Nächste Woche vormittags")).toBeVisible();
  await chat.getByRole("button").first().click();
  await expect(page.getByRole("heading", { name: "Der Termin steht" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Termin verschieben oder absagen" })).toBeVisible();
  expect(await world.calendar(world.hosts[0])).toHaveLength(1);
  expect((await world.mails(world.address("erika")))[0]).toContain("Beratung");
});

test("Ausnahmezeit anfragen, freigeben und im Gespräch wiederfinden", async ({ page, world }) => {
  const [host] = world.hosts;
  await db.schedule.update({ where: { userId: host.id }, data: { weekly: OFFICE } });
  const type = await world.eventType({ negotiation: RULES });
  await page.goto(`/${world.org.slug}/${type.slug}`);
  await page.getByRole("button", { name: "Sagen Sie uns, wann es Ihnen passt" }).click();
  await page.getByLabel("Name").fill("Erika Beispiel");
  await page.getByLabel("E-Mail").fill(world.address("erika"));
  await page.getByLabel("Firma (optional)").fill("Beispiel GmbH");
  await page.getByLabel("Wann passt es Ihnen?").fill("Nur früh am Morgen");
  await page.getByRole("button", { name: "Nachricht senden" }).click();
  await page.getByRole("log").getByRole("button").nth(1).click();
  await expect(page.getByText("Wir fragen beim Gastgeber nach.")).toBeVisible();
  await expect(page.getByLabel("Ihre Antwort")).toHaveCount(0);

  const [request] = await world.mails(host.email!);
  expect(request).toContain("Geht nur früh");
  await page.goto(new URL(request.match(/https?:\/\/\S+\/verhandlung\/freigabe\/[\w-]+/)![0]).pathname);
  await expect(page.getByRole("heading", { name: "Ausnahmezeit freigeben?" })).toBeVisible();
  await expect(page.getByText("Beispiel GmbH")).toBeVisible();
  await page.getByRole("button", { name: "Freigeben und buchen" }).click();
  await expect(page.getByRole("heading", { name: "Freigegeben und gebucht" })).toBeVisible();
  const [event, ...more] = await world.calendar(host);
  expect(more).toEqual([]);
  expect(event.description).toContain("Firma: Beispiel GmbH");
  await world.mails(world.address("erika"));

  const { token } = await db.negotiation.findFirstOrThrow({ where: { organizationId: world.org.id } });
  await page.goto(`/verhandlung/${token}`);
  await expect(page.getByText("Der Termin ist gebucht.")).toBeVisible();
  await page.getByRole("link", { name: "Termin ansehen" }).click();
  await expect(page.getByRole("heading", { name: "Beratung" })).toBeVisible();
});

test("Muss jeder Termin freigegeben werden, steht das im Chat und es bleibt eine Anfrage", async ({ page, world }) => {
  const [host] = world.hosts;
  const type = await world.eventType({ negotiation: { ...RULES, approval: "always" } });
  await page.goto(`/${world.org.slug}/${type.slug}?name=Erika%20Beispiel&email=${world.address("erika")}`);
  await page.getByRole("button", { name: "Sagen Sie uns, wann es Ihnen passt" }).click();
  const hint = page.getByText("Wird vom Gastgeber bestätigt. Sie bekommen eine E-Mail");
  await expect(hint).toBeVisible();
  await page.getByLabel("Wann passt es Ihnen?").fill("Nächste Woche vormittags");
  await page.getByRole("button", { name: "Nachricht senden" }).click();
  const chat = page.getByRole("log", { name: "Gespräch" });
  await expect(chat.getByText("Diese Zeiten sind frei:")).toBeVisible();
  await expect(hint).toBeVisible();
  await chat.getByRole("button").first().click();
  await expect(page.getByRole("heading", { name: "Die Anfrage ist gesendet" })).toBeVisible();
  expect(await world.calendar(host)).toEqual([]);
  expect((await db.booking.findFirstOrThrow({ where: { organizationId: world.org.id } })).status).toBe("PENDING");
  await world.mails(host.email!);
});

test("Mehrere Zeiten vorschlagen, der Gastgeber sucht sich eine aus", async ({ page, world }) => {
  const [host] = world.hosts;
  await db.schedule.update({ where: { userId: host.id }, data: { weekly: OFFICE } });
  const type = await world.eventType({ negotiation: { ...RULES, approval: "always" } });
  await page.goto(`/${world.org.slug}/${type.slug}?name=Erika%20Beispiel&email=${world.address("erika")}`);
  await page.getByRole("button", { name: "Sagen Sie uns, wann es Ihnen passt" }).click();
  await expect(page.getByText("bis zu drei Zeiten vorschlagen")).toBeVisible();
  await page.getByLabel("Wann passt es Ihnen?").fill("Nächste Woche");
  await page.getByRole("button", { name: "Nachricht senden" }).click();
  const chat = page.getByRole("log");
  await chat.getByRole("button", { name: "Mehrere Zeiten vorschlagen" }).click();
  await expect(chat.getByRole("button", { name: "Zeiten auswählen" })).toBeDisabled();
  await chat.getByRole("button").nth(0).click();
  await chat.getByRole("button").nth(1).click();
  await expect(chat.getByRole("button", { pressed: true })).toHaveCount(2);
  await chat.getByRole("button", { name: "2 Zeiten vorschlagen" }).click();
  await expect(page.getByText("Wir fragen beim Gastgeber nach.")).toBeVisible();

  const [request] = await world.mails(host.email!);
  expect(request).toContain("schlägt dir 2 Zeiten vor");
  await page.goto(new URL(request.match(/https?:\/\/\S+\/verhandlung\/freigabe\/[\w-]+/)![0]).pathname);
  await expect(page.getByRole("heading", { name: "Welche Zeit passt dir?" })).toBeVisible();
  await page.getByRole("button", { name: /buchen$/ }).nth(1).click();
  await expect(page.getByRole("heading", { name: "Freigegeben und gebucht" })).toBeVisible();
  expect(await world.calendar(host)).toHaveLength(1);
  const { pendingStarts } = await db.negotiation.findFirstOrThrow({ where: { organizationId: world.org.id } });
  expect((await db.booking.findFirstOrThrow({ where: { organizationId: world.org.id } })).startTime).toEqual(pendingStarts[1]);
  await world.mails(world.address("erika"));
});

test("Uhrzeiten mit Mittagspause und Freigabe einstellen", async ({ page, world }) => {
  const type = await world.eventType({ negotiation: { enabled: true } });
  await world.signIn(page);
  await page.goto(`/dashboard/event-types/${type.id}`);
  const hours = page.getByRole("group", { name: "Mögliche Uhrzeiten" });
  await expect(page.getByRole("radio", { name: "Jeden Termin erst freigeben" })).toBeChecked();
  await hours.getByLabel("Montag, Ende 1").fill("12:00");
  await hours.getByRole("button", { name: "Montag, weitere Zeit" }).click();
  await hours.getByLabel("Montag, Ende 2").fill("18:00");
  await hours.getByRole("button", { name: "Auf Dienstag bis Freitag übertragen" }).click();
  await hours.getByRole("checkbox", { name: "Freitag" }).uncheck();
  await page.getByRole("radio", { name: "Nur zusätzliche Zeiten freigeben" }).check();
  await page.getByRole("button", { name: "Speichern" }).click();
  const day = [{ start: "08:00", end: "12:00" }, { start: "13:00", end: "18:00" }];
  await expect
    .poll(async () => (await db.eventType.findUniqueOrThrow({ where: { id: type.id } })).negotiation)
    .toMatchObject({ enabled: true, approval: "outside", hours: { "1": day, "2": day, "3": day, "4": day } });
  await page.reload();
  await expect(hours.getByLabel("Donnerstag, Beginn 2")).toHaveValue("13:00");
  await expect(hours.getByRole("checkbox", { name: "Freitag" })).not.toBeChecked();
});

test("Fragen vor der Buchung stellt der Assistent im Chat", async ({ page, world }) => {
  const questions = [
    { id: "thema", text: "Worum geht es?", kind: "text", required: true, options: [] },
    { id: "budget", text: "Wie hoch ist das Budget?", kind: "text", required: true, options: [] },
  ];
  const type = await world.eventType({ intake: { enabled: true, mode: "chat", intro: "", questions } });
  await page.goto(`/${world.org.slug}/${type.slug}`);
  await chooseDay(page);
  const time = await chooseTime(page);
  await page.getByLabel("Name").fill("Erika Beispiel");
  await page.getByLabel("E-Mail").fill(world.address("erika"));
  await page.getByRole("button", { name: "Weiter zu den Fragen" }).click();
  await expect(page.getByRole("log").getByText("Worum geht es?")).toBeVisible();
  const answer = page.getByLabel("Ihre Antwort");
  await answer.fill("Umbau der Praxis");
  await answer.press("Enter");
  await expect(page.getByRole("log").getByText("Wie hoch ist das Budget?")).toBeVisible();
  await expect(answer).toBeFocused();
  await answer.fill("20.000 Euro");
  await page.getByRole("button", { name: "Senden" }).click();
  await expect(page.getByRole("heading", { name: "Der Termin steht" })).toBeVisible();
  await expect(page.locator("aside")).toContainText(time);
  const booking = await db.booking.findFirstOrThrow({ where: { organizationId: world.org.id } });
  expect(booking.intakeAnswers).toMatchObject([{ answer: "Umbau der Praxis" }, { answer: "20.000 Euro" }]);
});

test.describe("Ausfall", () => {
  test.use({ expectedErrors: /502/ });

  test("Fällt der Assistent aus, bleibt die Nachricht stehen", async ({ page, world }) => {
    const type = await world.eventType({ negotiation: RULES });
    await page.goto(`/${world.org.slug}/${type.slug}`);
    await page.getByRole("button", { name: "Sagen Sie uns, wann es Ihnen passt" }).click();
    await page.getByLabel("Name").fill("Erika Beispiel");
    await page.getByLabel("E-Mail").fill(world.address("erika"));
    const text = page.getByLabel("Wann passt es Ihnen?");
    await text.fill("Stromausfall am Montag");
    await page.getByRole("button", { name: "Nachricht senden" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "gerade nicht erreichbar" })).toBeVisible();
    await expect(text).toHaveValue("Stromausfall am Montag");
    expect(await db.negotiation.count({ where: { organizationId: world.org.id } })).toBe(0);
    await text.fill("Lieber Dienstag");
    await page.getByRole("button", { name: "Nachricht senden" }).click();
    const answer = page.getByLabel("Ihre Antwort");
    await expect(page.getByText("Diese Zeiten sind frei:")).toBeVisible();
    await answer.fill("Stromausfall am Mittwoch");
    await answer.press("Enter");
    await expect(page.getByRole("alert").filter({ hasText: "gerade nicht erreichbar" })).toBeVisible();
    await expect(answer).toHaveValue("Stromausfall am Mittwoch");
    await expect(page.getByRole("log").getByText("Stromausfall")).toHaveCount(0);
  });
});
