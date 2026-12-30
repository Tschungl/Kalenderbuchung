import { inDays } from "@/test/fixtures";
import { db } from "@/lib/db";
import { expect, test } from "./support/world";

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
    `/dashboard/bookings/${odd}/uebergeben`, `/dashboard/kunden/${odd}`, `/dashboard/kunden/${odd}/auskunft`, `/dashboard/event-types/${odd}`,
    `/dashboard/bookings?host=${odd}&zeit=${odd}&suche=${odd}&anzahl=${odd}`, `/dashboard/bookings/export?host=${odd}&zeit=${odd}&suche=${odd}`,
    `/dashboard/kunden?suche=${odd}&anzahl=${odd}`, `/dashboard/statistik?tage=${odd}`, `/dashboard/integrationen?zoom=${odd}`,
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
  const bodies = Object.keys(good).flatMap((field) => odd.map((value) => JSON.stringify({ ...good, start: "2020-01-05T10:00:00Z", [field]: value })));

  const failed: string[] = [];
  const check = async (what: string, status: number) => status >= 500 && failed.push(`${status} ${what.slice(0, 120)}`);
  const visitor = (n: number) => ({ "x-forwarded-for": `46.1.${n >> 8}.${n & 255}` });
  await Promise.all(urls.map(async (url, i) => check(url, (await request.get(url, { headers: visitor(i) })).status())));
  await Promise.all(
    bodies.map(async (data, i) => check(data, (await request.post("/api/bookings", { data, headers: { ...visitor(i), "content-type": "application/json" } })).status())),
  );
  expect(failed).toEqual([]);
});
