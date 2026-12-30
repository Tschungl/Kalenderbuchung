import { readdirSync } from "node:fs";
import type { User } from "@prisma/client";
import { freeSolution } from "@/lib/security/botCheck";
import { createFixture, inDays } from "@/test/fixtures";
import { db } from "@/lib/db";
import { equip, expect, sessionOf, test } from "./support/world";

/** Kennung der Aktion hinter einem Knopf. Sie steht in jeder Seite mit diesem Knopf und ist kein Geheimnis. */
const actionId = (html: string) => html.match(/&quot;id&quot;:&quot;([0-9a-f]{42})/)![1];

test("Anfragen fremder Organisationen lassen sich nicht über erratene Kennungen beantworten", async ({ request, baseURL, world }) => {
  const type = await world.eventType({ requiresConfirmation: true });
  const startTime = inDays(12, "10:00");
  const secret = `geheim-${world.org.slug}`;
  const booking = await db.booking.create({
    data: {
      organizationId: world.org.id, eventTypeId: type.id, hostId: world.hosts[0].id, status: "PENDING", approvalToken: secret,
      startTime, endTime: new Date(startTime.getTime() + 30 * 60_000), attendees: { create: { name: "Kim", email: world.address("kim") } },
    },
  });
  const id = actionId(await (await request.get(`/booking/anfrage/${secret}`)).text());
  const answer = async (token: unknown) => {
    const multipart = new FormData();
    multipart.append("_1_start", startTime.toISOString());
    multipart.append("0", JSON.stringify([token, null, "$K1"]));
    const res = await request.post("/", { headers: { "Next-Action": id, Origin: baseURL!, Accept: "text/x-component" }, multipart });
    return res.text();
  };
  // Als Suchfilter hätte schon der Anfang der Kennung gereicht
  for (const guess of [{ startsWith: "geheim" }, { not: null }, [secret]]) expect(await answer(guess)).toContain('"ok":false');
  expect((await db.booking.findUniqueOrThrow({ where: { id: booking.id } })).status).toBe("PENDING");
  expect(await answer(secret)).toContain('"ok":true');
  expect((await db.booking.findUniqueOrThrow({ where: { id: booking.id } })).status).toBe("CONFIRMED");
});

const ODD = ["%00", "a%00b", "a".repeat(3000), "%F0%9F%98%80", "'%22--", "..%2f..%2fetc"];

test("Unsinnige Adressen führen auch angemeldet nie zu einem Serverfehler", async ({ page, world }) => {
  await world.signIn(page);
  const urls = ODD.flatMap((odd) => [
    `/dashboard/bookings/${odd}`, `/dashboard/bookings?zeit=woche&ab=${odd}&host=${odd}`, `/dashboard/abwesenheit?person=${odd}&von=${odd}&bis=${odd}`, `/dashboard/bookings/${odd}/uebergeben`, `/dashboard/kunden/${odd}`, `/dashboard/kunden/${odd}/auskunft`, `/dashboard/event-types/${odd}`,
    `/dashboard/bookings?host=${odd}&zeit=${odd}&suche=${odd}&anzahl=${odd}`, `/dashboard/bookings/export?host=${odd}&zeit=${odd}&suche=${odd}`,
    `/dashboard/kunden?suche=${odd}&anzahl=${odd}`, `/dashboard/statistik?tage=${odd}`, `/dashboard/integrationen?zoom=${odd}`, `/dashboard/protokoll?bereich=${odd}&wer=${odd}&anzahl=${odd}`,
  ]);
  const answers = await Promise.all(urls.map(async (url) => ({ url: url.slice(0, 100), status: (await page.request.get(url)).status() })));
  expect(answers.filter(({ status }) => status >= 500)).toEqual([]);
});

test("Unsinnige Angaben führen nie zu einem Serverfehler", async ({ request, world }) => {
  const type = await world.eventType();
  const page = `/${world.org.slug}/${type.slug}`;
  const month = "from=2027-01-01T00:00:00Z&to=2027-01-20T00:00:00Z";
  const slots = `/api/slots?org=${world.org.slug}&event=${type.slug}`;
  const urls = ODD.flatMap((odd) => [
    `/${odd}`, `/${world.org.slug}/${odd}`, `/embed/${odd}/${odd}`, `/booking/${odd}`, `/booking/${odd}/verschieben`, `/booking/anfrage/${odd}`,
    `/verhandlung/${odd}`, `/verhandlung/freigabe/${odd}`, `/invite/${odd}`, `/site/${odd}`, `/login?error=${odd}`, `${page}?lang=${odd}&lang=en`,
    `/api/bookings/${odd}/termin.ics`, `/api/logo/${odd}/${odd}`, `/api/domains/check?domain=${odd}`, `/api/slots?org=${odd}&event=${odd}&${month}`, `${slots}&${month}&move=${odd}`,
  ]);
  urls.push(`${slots}&from=0000-01-01T00:00:00Z&to=0000-01-05T00:00:00Z`, `${slots}&from=9999-12-30T00:00:00Z&to=9999-12-31T00:00:00Z`);
  const good = { org: world.org.slug, event: type.slug, start: "2027-01-05T10:00:00Z", name: "Kim", email: world.address("kim"), timeZone: "Europe/Berlin" };
  const odd = [null, 1e308, "\0", "\ud800", "x".repeat(70_000), [], {}, { not: "" }, "0000-01-01T00:00:00Z", "9999-12-31T23:59:59Z"];
  const bodies = Object.keys(good).flatMap((field) => odd.map((value) => JSON.stringify({ ...good, start: "2020-01-05T10:00:00Z", proof: freeSolution(), [field]: value })));

  const failed: string[] = [];
  const check = async (what: string, status: number) => status >= 500 && failed.push(`${status} ${what.slice(0, 120)}`);
  const visitor = (n: number) => ({ "x-forwarded-for": `46.1.${n >> 8}.${n & 255}` });
  await Promise.all(urls.map(async (url, i) => check(url, (await request.get(url, { headers: visitor(i) })).status())));
  await Promise.all(
    bodies.map(async (data, i) => check(data, (await request.post("/api/bookings", { data, headers: { ...visitor(i), "content-type": "application/json" } })).status())),
  );
  expect(failed).toEqual([]);
});

test("Niemand bekommt über irgendeine Adresse zu sehen, was nicht für ihn bestimmt ist", async ({ playwright, baseURL, world }) => {
  const { org, hosts: [owner, colleague] } = world;
  const secrets = {
    kunde: `Geheimkunde ${org.slug}`, notiz: `Geheimnotiz ${org.slug}`, adresse: world.address("geheim"), einladung: world.address("eingeladen"),
    webhook: `https://example.com/geheim-${org.slug}`, schluessel: `Geheimschluessel ${org.slug}`,
  };
  const [type, course] = [await world.eventType(), await world.eventType({ seats: 5 })];
  const attendees = { create: { name: secrets.kunde, email: secrets.adresse } };
  const book = (eventTypeId: string, day: number, more: object = {}) =>
    db.booking.create({
      data: { organizationId: org.id, eventTypeId, hostId: owner.id, startTime: inDays(day, "10:00"), endTime: inDays(day, "10:30"), notes: secrets.notiz, attendees, ...more },
      include: { attendees: true },
    });
  const groupId = `kurs-${org.slug}`;
  const [booking] = await Promise.all([book(type.id, 5), book(type.id, -5), book(course.id, 6, { groupId })]);
  await db.webhook.create({ data: { organizationId: org.id, url: secrets.webhook, events: ["booking.created"], secret: "s" } });
  await db.apiKey.create({ data: { organizationId: org.id, name: secrets.schluessel, prefix: "kb_test", hash: `hash-${org.slug}`, createdById: owner.id } });
  await db.invitation.create({ data: { organizationId: org.id, email: secrets.einladung, role: "MEMBER", invitedById: owner.id, expiresAt: inDays(5, "10:00") } });
  await db.organization.update({ where: { id: org.id }, data: { membersSeeAll: false } });

  // Neue Seiten sind von selbst dabei. Nur wenn sie eine eigene Kennung in der Adresse haben, fehlt sie hier zuerst.
  const ids: Record<string, string> = { "bookings/[id]": booking.id, "gruppe/[groupId]": groupId, "kunden/[id]": booking.attendees[0].id, "event-types/[id]": type.id };
  const pages = readdirSync("src/app/dashboard", { recursive: true, encoding: "utf8" })
    .filter((path) => /(^|\/)(page\.tsx|route\.ts)$/.test(path))
    .map((path) => `/dashboard/${path}`.replace(/\/[^/]+$/, "").replace(/([\w-]+)\/\[\w+\]/, (part, folder) => `${folder}/${ids[part] ?? "FEHLT"}`));
  expect(pages.filter((path) => /FEHLT|\[/.test(path))).toEqual([]);
  expect(pages.length).toBeGreaterThan(15);
  const month = `from=${inDays(1, "00:00").toISOString()}&to=${inDays(20, "00:00").toISOString()}`;
  const urls = [...pages, "/dashboard/bookings?zeit=vergangen", `/dashboard/bookings?suche=${org.slug}`, `/dashboard/kunden?suche=${org.slug}`, "/dashboard/bookings/export?zeit=vergangen"];

  const stranger = await createFixture("e2e", 1);
  await equip(stranger.hosts[0]);
  // So fragt der Browser beim Weiterklicken: nur nach der Seite, ohne den Rahmen des Dashboards. Prüfte bloß der Rahmen die
  // Berechtigung, käme man so an ihm vorbei.
  const tree = encodeURIComponent(JSON.stringify(["", { children: ["dashboard", { children: ["__PAGE__", {}] }] }]));
  /** Ruft alle Adressen auf und liefert, was davon zu sehen war. Wer angemeldet ist, gibt sich als Mitglied der Organisation aus. */
  const look = async (user: User | null, n: number) => {
    const cookies = user ? [["authjs.session-token", sessionOf(user)], ["current_org", org.id]] : [];
    const visitor = await playwright.request.newContext({
      baseURL,
      extraHTTPHeaders: { "x-forwarded-for": `46.2.0.${n}` },
      storageState: { cookies: cookies.map(([name, value]) => ({ name, value, domain: "localhost", path: "/", expires: -1, httpOnly: true, secure: false, sameSite: "Lax" as const })), origins: [] },
    });
    const seen = new Set<string>();
    const failed: string[] = [];
    for (const url of urls) {
      const answer = await visitor.get(url, { headers: { rsc: "1", "next-router-state-tree": tree } });
      if (answer.status() >= 500) failed.push(url);
      const text = await answer.text();
      for (const [name, secret] of Object.entries(secrets)) if (text.includes(secret)) seen.add(name);
    }
    const slots = await Promise.all([`event=${type.slug}&team=alle`, `event=${type.slug}&team=${owner.id}`, `event=${course.slug}&group=${groupId}`].map((query) => visitor.get(`/api/slots?org=${org.slug}&${query}&${month}`)));
    await visitor.dispose();
    return { seen: [...seen].sort(), times: slots.map((answer) => answer.status()), failed };
  };
  try {
    const nothing = { seen: [], times: [404, 404, 404], failed: [] };
    expect(await look(null, 1), "ohne Anmeldung").toEqual(nothing);
    expect(await look(stranger.hosts[0], 2), "Inhaber einer anderen Organisation").toEqual(nothing);
    expect(await look(colleague, 3), "Mitglied ohne Einblick in fremde Termine").toEqual(nothing);
    // Die Inhaberin sieht auf denselben Seiten alles, die Suche oben hätte also etwas gefunden
    expect(await look(owner, 4), "Inhaberin").toEqual({ seen: Object.keys(secrets).sort(), times: [200, 200, 200], failed: [] });
  } finally {
    await stranger.remove();
  }
});
