import { db } from "@/lib/db";
import { chooseDay, chooseTime, expect, fillContact, test } from "./support/world";

test("Gibt es zur Videokonferenz keinen Link, steht überall, von wem er kommt", async ({ page, world }) => {
  // Teams-Links entstehen nur über Outlook, hier hat der Gastgeber einen Google Kalender
  const type = await world.eventType({ title: "Beratung", locationType: "MS_TEAMS" });
  const [host] = world.hosts;
  await page.goto(`/${world.org.slug}/${type.slug}`);
  await chooseDay(page);
  await chooseTime(page);
  await fillContact(page, "Erika Beispiel", world.address("erika"));
  await page.getByRole("button", { name: "Termin buchen" }).click();
  await expect(page.getByRole("heading", { name: "Der Termin steht" })).toBeVisible();
  const note = page.getByText(`Den Link bekommen Sie von ${host.name}.`);
  await expect(note).toBeVisible();
  await page.getByRole("link", { name: "Termin verschieben oder absagen" }).click();
  await expect(page).toHaveURL(/\/booking\//);
  await expect(note).toBeVisible();

  const { id } = await db.booking.findFirstOrThrow({ where: { eventTypeId: type.id } });
  await world.signIn(page);
  await page.goto(`/dashboard/bookings/${id}`);
  await expect(page.getByText("Es gibt noch keinen Link. Bitte schick ihn selbst.")).toBeVisible();
});
