import { expect, type Page } from "@playwright/test";
import { db } from "@/lib/db";
import { QUESTION_KINDS, hasOptions, type QuestionKind } from "@/lib/questionKinds";
import { ALWAYS, inDays } from "@/test/fixtures";
import type { World } from "./world";

/** Alle Arten von Fragen */
const QUESTIONS = Object.keys(QUESTION_KINDS).map((kind, i) => ({
  id: kind, text: `Frage zu ${kind}`, kind, required: i % 2 === 0, options: hasOptions(kind as QuestionKind) ? ["Erstens", "Zweitens"] : [],
}));

/** Eine Firma, bei der auf jeder Seite etwas steht */
export async function fill(world: World) {
  const type = await world.eventType({
    title: "Beratung", description: "Wir besprechen Ihr Anliegen.", maxGuests: 2, changeNoticeMin: 1440, maxPerDay: 20, mode: "ROUND_ROBIN", hostChoice: true,
    moreDurations: [15, 60], hours: { enabled: true, beyond: true, weekly: ALWAYS }, bookableFrom: "2026-01-01", bookableUntil: "2099-12-31",
    intake: { enabled: true, mode: "form", questions: QUESTIONS },
  });
  await world.eventType({ title: "Teamgespräch", mode: "COLLECTIVE" });
  await world.eventType({ title: "Herbstaktion", bookableFrom: "2026-10-01", bookableUntil: "2026-11-30" });
  // Zwei Wochen lang derselbe Termin, als Serie eingetragen
  const [booking] = await Promise.all(
    [3, 10].map((days) =>
      db.booking.create({
        data: {
          organizationId: world.org.id,
          eventTypeId: type.id,
          hostId: world.hosts[0].id,
          seriesId: `serie-${world.org.slug}`,
          startTime: inDays(days, "10:00"),
          endTime: inDays(days, "10:30"),
          meetingUrl: "https://meet.google.com/abc-defg-hij",
          notes: "Fragen zum Umbau",
          attendees: { create: { name: "Erika Beispiel", email: world.address("erika") } },
        },
      }),
    ),
  );
  const request = await db.booking.create({
    data: {
      organizationId: world.org.id,
      eventTypeId: type.id,
      hostId: world.hosts[0].id,
      status: "PENDING",
      approvalToken: `antwort-${world.org.slug}`,
      startTime: inDays(4, "10:00"),
      endTime: inDays(4, "10:30"),
      intakeAnswers: [{ questionId: "ziel", question: "Was ist das Ziel?", answer: "Neue Webseite" }],
      attendees: { create: { name: "Paul Muster", email: world.address("paul") } },
    },
  });
  const course = await world.eventType({ title: "Yogakurs", seats: 10 });
  const groupId = `kurs-${world.org.slug}`;
  for (const [i, name] of ["Miriam", "Jonas", "Nele"].entries()) {
    await db.booking.create({
      data: {
        organizationId: world.org.id, eventTypeId: course.id, hostId: world.hosts[0].id, groupId, startTime: inDays(5, "10:00"), endTime: inDays(5, "10:30"),
        status: i === 2 ? "CANCELLED" : "CONFIRMED", notes: "Zum ersten Mal dabei", meetingUrl: "https://meet.google.com/abc-defg-hij",
        attendees: { create: { name, email: world.address(name.toLowerCase()), phone: "030 5550123" } },
      },
    });
  }
  const says = (role: string, text: string) => ({ role, text, at: inDays(-1, "09:30").toISOString() });
  const customer = { organizationId: world.org.id, eventTypeId: type.id, customerName: "Paula Beispiel", customerEmail: world.address("paula"), timeZone: "Europe/Berlin" };
  const talk = [says("customer", "Geht es auch abends?"), says("assistant", "Um 19 Uhr müsste ich nachfragen. Soll ich?"), says("customer", "Ja, gern."), says("system", "Der Gastgeber wurde gefragt.")];
  const waiting = await db.negotiation.create({
    data: { ...customer, status: "AWAITING_APPROVAL", approvalToken: `freigabe-${world.org.slug}`, pendingStart: inDays(6, "19:00"), pendingReason: "Arbeitet tagsüber", transcript: talk },
  });
  await db.negotiation.create({ data: { ...customer, status: "BOOKED", bookingId: booking.id, transcript: talk.slice(0, 3) } });
  const [organizationId, userId] = [world.org.id, world.hosts[0].id];
  await db.activity.createMany({
    data: [
      { organizationId, userId, area: "termine", text: `hat den Termin am {${inDays(3, "10:00").toISOString()}} von {0} an {0} übergeben`, textEn: `handed over the appointment on {${inDays(3, "10:00").toISOString()}} from {0} to {0}`, people: [userId], bookingId: booking.id },
      { organizationId, actor: "Ein anderes Programm", area: "termine", text: "hat den Termin für alle verschoben", textEn: "rescheduled the appointment for everyone", bookingId: groupId },
    ],
  });
  return { type, booking, request, course, groupId, waiting };
}

export const DAY = inDays(3, "10:00").toISOString().slice(0, 10);
/** Alle Seiten des Dashboards, „…“ steht für eine Kennung */
export const DASHBOARD = ["", "/bookings", `/bookings?zeit=woche&ab=${DAY}`, `/bookings?zeit=woche&ab=${DAY}&host=ich`, "/bookings/…", `/abwesenheit?von=${DAY}&bis=2027-03-31`, "/bookings/neu", "/bookings/…/uebergeben", "/bookings/…/verschieben", "/bookings/gruppe/…", "/kunden", "/kunden/…", "/availability", "/verhandlungen", "/konto", "/statistik", "/team", "/gestaltung", "/integrationen", "/integrationen/schnittstelle", "/settings", "/protokoll", "/betrieb", "/event-types/new", "/event-types/…", "/event-types/…?gruppe"];

/** Meldet sich an, öffnet eine Seite aus `DASHBOARD` und wartet, bis alles da ist */
export async function openDashboard(page: Page, world: World, { type, booking, course, groupId }: Awaited<ReturnType<typeof fill>>, path: string) {
  await world.signIn(page);
  if (path === "/betrieb") await world.operate(world.hosts[0]);
  const customer = await db.attendee.findFirstOrThrow({ where: { email: world.address("erika"), bookingId: booking.id } });
  const own = world.hosts[0].id;
  await db.schedule.update({ where: { userId: own }, data: { overrides: [{ date: DAY, intervals: [] }] } });
  const id = path.startsWith("/kunden") ? customer.id : path.includes("/gruppe/") ? groupId : path.startsWith("/bookings") ? booking.id : path.endsWith("?gruppe") ? course.id : type.id;
  await page.goto(`/dashboard${path.replace("…", id).replace("host=ich", `host=${own}`)}`);
  if (path.startsWith("/abwesenheit")) await expect(page.getByRole("combobox", { name: /Was soll passieren|What should happen/ }).first()).toBeVisible();
  if (path.includes("/gruppe/")) await page.getByText(/Eine Absage|One cancellation/).click();
  if (path.endsWith("/schnittstelle")) await page.evaluate(() => document.querySelectorAll("details").forEach((box) => (box.open = true)));
  if (path.endsWith("/uebergeben")) await expect(page.getByRole("radio").first()).toBeVisible();
  if (path.endsWith("/neu") || path.endsWith("/verschieben")) await page.locator(".slot-btn").first().waitFor();
  if (path === "/bookings/…" || path === "/kunden/…") await expect(page.getByRole("heading", { name: /Serie|series/i })).toBeVisible();
}
