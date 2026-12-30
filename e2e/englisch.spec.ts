import type { Page } from "@playwright/test";
import { db } from "@/lib/db";
import { chooseTime, expect, test, type World } from "./support/world";

test.use({ locale: "en-US" });

const GERMAN = /[äöüß„]|\b(der|das|den|dem|und|oder|nicht|ist|ein|eine|einen|mit|für|von|zu|zum|bei|bitte|noch|schon|Uhr|Termin|Termine|Zeit|Zeiten|Anfrage|Gast|Gastgeber|Kunde|Januar|Februar|März|Mai|Juni|Juli|Oktober|Dezember|Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag|Di|Mi|Wann|Wo|Grund|Datenschutz|Impressum|Weiter|Senden|Abbrechen|Schließen)\b/;

/** Kein deutsches Wort auf der Seite, auch nicht in Beschriftungen für Vorleseprogramme, und nichts steht seitlich über */
async function checkEnglish(page: Page, step: string) {
  await expect(page.locator("html"), step).toHaveAttribute("lang", "en");
  const texts = await page.evaluate(() => {
    const labels = [...document.querySelectorAll("*")].flatMap((el) => ["aria-label", "placeholder", "title", "alt"].map((name) => el.getAttribute(name)));
    return [document.title, document.body.innerText, ...labels].filter(Boolean).flatMap((text) => text!.split("\n"));
  });
  expect.soft(texts.filter((text) => GERMAN.test(text) && text !== "Deutsch"), step).toEqual([]);
  expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${step}: seitlich scrollbar`).toBeLessThanOrEqual(0);
}

async function chooseDay(page: Page, index = 2) {
  await page.locator(".slot-btn").first().waitFor();
  await page.getByRole("button", { name: "Next month" }).click();
  await page.locator(".day-btn.is-free").nth(index).click();
}

async function fillContact(page: Page, name: string, email: string) {
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Email", { exact: true }).fill(email);
}

/** Eine Firma, die ihre Kunden in der Sprache des Browsers anspricht */
async function byBrowser(world: World) {
  await db.organization.update({ where: { id: world.org.id }, data: { language: null, name: "Harbour Consulting", imprintUrl: "https://example.com/legal" } });
  for (const [i, host] of world.hosts.entries()) await db.user.update({ where: { id: host.id }, data: { name: `Host ${i + 1}` } });
}

test("Wer einen englischen Browser hat, bucht, verschiebt und sagt auf Englisch ab", async ({ page, world }) => {
  await byBrowser(world);
  const questions = [
    { id: "goal", text: "What is your goal?", kind: "long", required: true },
    { id: "terms", text: "I have read the terms", kind: "checkbox", required: false },
  ];
  await world.eventType({ title: "Introductory call", maxGuests: 2, changeNoticeMin: 60, intake: { enabled: true, mode: "form", questions } });
  const [host] = world.hosts;
  const [customer, colleague] = [world.address("alex"), world.address("colleague")];

  await page.goto(`/${world.org.slug}`);
  await expect(page).toHaveTitle("Book an appointment with Harbour Consulting");
  await checkEnglish(page, "Übersicht");
  await page.getByRole("link", { name: /Introductory call/ }).click();
  await chooseDay(page);
  await checkEnglish(page, "Zeit auswählen");
  await chooseTime(page);
  await page.getByRole("button", { name: "Invite colleagues" }).click();
  await checkEnglish(page, "Formular");
  await fillContact(page, "Alex Example", customer);
  await page.getByLabel("What is your goal?").fill("A new website");
  await page.getByLabel("Email of colleague 1").fill(colleague);
  await page.getByRole("button", { name: "Book appointment" }).click();
  await expect(page.getByRole("heading", { name: "Your appointment is booked" })).toBeVisible();
  await checkEnglish(page, "Bestätigung");

  const [confirmation] = await world.mails(customer);
  expect(confirmation).toContain("Subject: Confirmed: Introductory call");
  for (const mail of [confirmation, ...(await world.mails(colleague))]) expect(mail.slice(mail.indexOf("\r\n\r\n"))).not.toMatch(GERMAN);
  const [forHost] = await world.mails(host.email!);
  expect(forHost).toContain("Sprache: Englisch");
  expect(forHost).toContain("I have read the terms: Nein");

  await page.goto(confirmation.match(/http:\/\/localhost:\d+\/booking\/[\w-]+/)![0]);
  await expect(page).toHaveTitle("Manage appointment · Harbour Consulting");
  await expect(page.getByText(/^Possible until \w+day/)).toBeVisible();
  await checkEnglish(page, "Termin verwalten");
  await page.getByRole("link", { name: "Move appointment" }).click();
  await chooseDay(page, 3);
  await chooseTime(page);
  await checkEnglish(page, "Verschieben");
  await page.getByRole("button", { name: "Move appointment" }).click();
  await expect(page.getByRole("heading", { name: "Your appointment has been moved" })).toBeVisible();
  await page.getByRole("link", { name: "Reschedule or cancel" }).click();
  await page.getByRole("button", { name: "Cancel appointment" }).click();
  await checkEnglish(page, "Absagen");
  await page.getByRole("button", { name: "Yes, cancel it" }).click();
  await expect(page.getByText("This appointment has been cancelled.")).toBeVisible();
  await checkEnglish(page, "Abgesagt");
  expect((await world.mails(customer, 3)).at(-1)).toContain("Subject: Cancelled: Introductory call");

  await page.getByRole("link", { name: "Book a new appointment" }).click();
  await expect(page).toHaveURL(/\?lang=en$/);
});

test("Anfragen und Meldungen auf Englisch", async ({ page, world }) => {
  await byBrowser(world);
  const questions = [{ id: "phone", text: "Your phone number", kind: "phone", required: true }];
  const type = await world.eventType({ title: "Site visit", requiresConfirmation: true, intake: { enabled: true, mode: "form", questions } });
  await page.goto(`/${world.org.slug}/${type.slug}`);
  await chooseDay(page);
  await chooseTime(page);
  await fillContact(page, "Alex Example", world.address("alex"));
  await page.getByLabel("Your phone number").fill("+44 20 7946 0000");
  await page.getByRole("button", { name: "Request appointment" }).click();
  await expect(page.getByRole("heading", { name: "Your request has been sent" })).toBeVisible();
  await checkEnglish(page, "Anfrage gesendet");
  await page.getByRole("link", { name: "Change or withdraw the request" }).click();
  await expect(page.getByText("Not confirmed yet")).toBeVisible();
  await checkEnglish(page, "Anfrage");
  await page.getByRole("button", { name: "Withdraw request" }).click();
  await page.getByRole("button", { name: "Yes, withdraw it" }).click();
  await expect(page.getByText("This request was withdrawn.")).toBeVisible();
  await checkEnglish(page, "Zurückgezogen");
});

test("Chat auf Englisch", async ({ page, world }) => {
  await byBrowser(world);
  const type = await world.eventType({ title: "Consulting", negotiation: { enabled: true, extendedStart: "05:00", extendedEnd: "22:00", approval: "outside" } });
  await page.goto(`/${world.org.slug}/${type.slug}`);
  await page.getByRole("button", { name: "Tell us when it suits you" }).click();
  await checkEnglish(page, "Chat beginnen");
  await fillContact(page, "Alex Example", world.address("alex"));
  await page.getByLabel("When does it suit you?").fill("Next week in the morning");
  await page.getByRole("button", { name: "Send message" }).click();
  const chat = page.getByRole("log", { name: "Conversation" });
  await expect(chat.getByText("These times are available:")).toBeVisible();
  await checkEnglish(page, "Gespräch");
  const { token } = await db.negotiation.findFirstOrThrow({ where: { organizationId: world.org.id } });
  await chat.getByRole("button").first().click();
  await expect(page.getByRole("heading", { name: "Your appointment is booked" })).toBeVisible();
  await checkEnglish(page, "Im Chat gebucht");
  await page.goto(`/verhandlung/${token}`);
  await expect(page).toHaveTitle("Find a time by chat · Harbour Consulting");
  await expect(page.getByRole("link", { name: "View appointment" })).toBeVisible();
  await checkEnglish(page, "Gespräch wieder geöffnet");
});

test("Eine selbst gewählte Sprache bleibt beim Buchen", async ({ page, world }) => {
  await byBrowser(world);
  await world.eventType({ title: "Kennenlernen" });
  await page.goto(`/${world.org.slug}`);
  await page.getByRole("link", { name: "Deutsch" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await expect(page.getByRole("link", { name: "English" })).toBeVisible();
  await page.getByRole("link", { name: /Kennenlernen/ }).click();
  await expect(page).toHaveURL(/\?lang=de$/);
  await page.getByRole("button", { name: "Nächster Monat" }).click();
  await page.locator(".day-btn.is-free").nth(2).click();
  await chooseTime(page);
  await page.getByLabel("Name", { exact: true }).fill("Alex Beispiel");
  await page.getByLabel("E-Mail", { exact: true }).fill(world.address("alex"));
  await page.getByRole("button", { name: "Termin buchen" }).click();
  await expect(page.getByRole("heading", { name: "Der Termin steht" })).toBeVisible();
  expect((await world.mails(world.address("alex")))[0]).toContain("Guten Tag Alex Beispiel,");
});

test("Inhaber legt die Sprache fest, für alle und für einen Meeting-Typ", async ({ page, world }) => {
  await world.eventType({ title: "Beratung", slug: "beratung" });
  const visit = async (path: string) => {
    await page.goto(`/${world.org.slug}${path}`);
    // Auf der Seite selbst gibt es dann nichts umzustellen
    await expect(page.getByRole("link", { name: /^(English|Deutsch)$/ })).toHaveCount(0);
    return page.locator("html").getAttribute("lang");
  };
  expect(await visit("")).toBe("de");

  await world.signIn(page);
  await page.goto("/dashboard/gestaltung");
  await page.getByText("Englisch", { exact: true }).click();
  await expect(page.getByText("Anrede der Kunden")).toHaveCount(0);
  await expect(page.getByText("Book appointment")).toBeVisible();
  await page.getByRole("button", { name: "Gestaltung speichern" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Gespeichert" })).toBeVisible();
  await expect.poll(() => visit("")).toBe("en");

  const { id } = await db.eventType.findFirstOrThrow({ where: { organizationId: world.org.id } });
  await page.goto(`/dashboard/event-types/${id}`);
  await expect(page.getByLabel("Sprache für Kunden")).toHaveText(/Wie in der Gestaltung \(Englisch\)/);
  await page.getByLabel("Sprache für Kunden").selectOption("Deutsch");
  await page.getByRole("button", { name: "Änderungen speichern" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Gespeichert" })).toBeVisible();
  await expect.poll(() => visit("/beratung")).toBe("de");
  await expect.poll(() => visit("")).toBe("en");
});

test.describe("Adresse ohne Seite", () => {
  test.use({ expectedErrors: /404/ });

  test("Fehlerseite auf Englisch", async ({ page }) => {
    await page.goto("/does-not-exist");
    await expect(page.getByRole("heading", { name: "This page does not exist" })).toBeVisible();
    await expect(page).toHaveTitle("Page not found");
  });
});

test("Fragen und Texte eines deutschen Meeting-Typs übersetzt die KI beim Speichern", async ({ page, world, browser }) => {
  await byBrowser(world);
  const questions = [{ id: "thema", text: "Worum geht es?", kind: "select", required: true, options: ["Neubau", "Umbau"] }];
  const type = await world.eventType({ title: "Erstgespräch", description: "Wir lernen uns kennen.", customerNote: "Bitte bringen Sie Pläne mit.", intake: { enabled: true, mode: "form", questions } });
  await world.signIn(page);
  await page.goto(`/dashboard/event-types/${type.id}`);
  await expect(page.getByRole("switch", { name: /Automatisch mit KI übersetzen/ })).toBeChecked();
  await page.getByText("Englische Fassung ansehen und ändern").click();
  await expect(page.getByText("(6 von 6 fehlen noch)")).toBeVisible();
  await page.getByRole("button", { name: "Änderungen speichern" }).click();
  await expect(page.getByText("Gespeichert und übersetzt")).toBeVisible();
  await expect(page.getByText("(vollständig)")).toBeVisible();
  // Eine eigene Fassung bleibt stehen
  await expect(page.getByLabel("Umbau", { exact: true })).toHaveValue("Conversion");
  await page.getByLabel("Umbau", { exact: true }).fill("Refurbishment");
  await page.getByRole("button", { name: "Änderungen speichern" }).click();
  await expect(page.getByText("Gespeichert", { exact: true })).toBeVisible();

  // Ein Kunde mit deutschem Browser schaltet auf Englisch um
  const context = await browser.newContext({ locale: "de-DE", extraHTTPHeaders: { "x-forwarded-for": "46.1.2.3" } });
  const visitor = await context.newPage();
  await visitor.goto(`/${world.org.slug}/${type.slug}`);
  await expect(visitor.getByRole("heading", { name: "Erstgespräch" })).toBeVisible();
  await visitor.getByRole("link", { name: "English" }).click();
  await expect(visitor.getByRole("heading", { name: "Introductory call" })).toBeVisible();
  await chooseDay(visitor);
  await chooseTime(visitor);
  await checkEnglish(visitor, "Formular");
  const customer = world.address("alex");
  await fillContact(visitor, "Alex Example", customer);
  await expect(visitor.getByRole("group", { name: "What is it about?" })).toBeVisible();
  await visitor.getByLabel("Refurbishment").check();
  await visitor.getByRole("button", { name: "Book appointment" }).click();
  await expect(visitor.getByRole("heading", { name: "Your appointment is booked" })).toBeVisible();
  await expect(visitor.getByText("Please bring your plans.")).toBeVisible();
  await checkEnglish(visitor, "Bestätigung");

  const [confirmation] = await world.mails(customer);
  expect(confirmation).toContain("Subject: Confirmed: Introductory call");
  expect(confirmation).toContain("Please bring your plans.");
  await visitor.goto(confirmation.match(/http:\/\/localhost:\d+\/booking\/[\w-]+/)![0]);
  await expect(visitor.getByText("Refurbishment")).toBeVisible();
  await checkEnglish(visitor, "Termin verwalten");
  await context.close();

  // Der Gastgeber liest seine eigenen Fragen
  const [forHost] = await world.mails(world.hosts[0].email!);
  expect(forHost).toContain("Worum geht es?: Umbau");
});
