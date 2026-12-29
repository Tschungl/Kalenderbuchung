import { auth, calendar as googleCalendar, type calendar_v3 } from "@googleapis/calendar";
import { db } from "@/lib/db";
import type { Interval } from "@/lib/availability";
import { cutOut, isIgnored, type IgnoredEvent } from "@/lib/ignoredEvent";
import { decryptSecret, encryptSecret } from "@/lib/security/crypto";

/** OAuth-Client für einen User, mit automatischer Token-Erneuerung und Speicherung. */
async function getAuthClient(userId: string) {
  const account = await db.account.findFirst({ where: { userId, provider: "google" } });
  if (!account?.refresh_token && !account?.access_token) {
    throw new Error(`Kein Google-Konto für User ${userId} verbunden`);
  }
  const client = new auth.OAuth2(process.env.AUTH_GOOGLE_ID, process.env.AUTH_GOOGLE_SECRET);
  client.setCredentials({
    access_token: decryptSecret(account.access_token) ?? undefined,
    refresh_token: decryptSecret(account.refresh_token) ?? undefined,
    expiry_date: account.expires_at ? account.expires_at * 1000 : undefined,
  });
  client.on("tokens", async (tokens) => {
    await db.account.update({
      where: { provider_providerAccountId: { provider: "google", providerAccountId: account.providerAccountId } },
      data: {
        access_token: encryptSecret(tokens.access_token) ?? undefined,
        refresh_token: encryptSecret(tokens.refresh_token) ?? undefined,
        expires_at: tokens.expiry_date ? Math.floor(tokens.expiry_date / 1000) : undefined,
      },
    });
  });
  return client;
}

async function calendarFor(userId: string): Promise<calendar_v3.Calendar> {
  return googleCalendar({ version: "v3", auth: await getAuthClient(userId) });
}

const TIMEOUT = { timeout: 10_000 };

/** Belegt-Zeiten aus dem primären Google-Kalender. Mit `ignore` zählt dieser eine Termin nicht als belegt. */
export async function getGoogleBusy(userId: string, timeMin: Date, timeMax: Date, ignore?: IgnoredEvent): Promise<Interval[]> {
  const calendar = await calendarFor(userId);
  const [freebusy, others] = await Promise.all([
    calendar.freebusy.query(
      { requestBody: { timeMin: timeMin.toISOString(), timeMax: timeMax.toISOString(), items: [{ id: "primary" }] } },
      TIMEOUT,
    ),
    ignore && ignore.start < timeMax && ignore.end > timeMin ? otherEvents(calendar, ignore) : null,
  ]);
  const primary = freebusy.data.calendars?.primary;
  // Google meldet Fehler einzelner Kalender in einer sonst erfolgreichen Antwort. Das darf nicht wie "alles frei" aussehen.
  if (primary?.errors?.length) throw new Error(`Google-Kalender nicht lesbar: ${primary.errors.map((e) => e.reason).join(", ")}`);
  const busy = (primary?.busy ?? []).filter((b) => b.start && b.end).map((b) => ({ start: new Date(b.start!), end: new Date(b.end!) }));
  return others && ignore ? [...cutOut(busy, ignore), ...others] : busy;
}

/**
 * Alles, was zur Zeit eines Termins sonst noch im Kalender steht. Nötig, weil Google Belegt-Zeiten
 * zusammenfasst: ein zweiter Termin zur selben Zeit ist darin nicht zu erkennen.
 */
async function otherEvents(calendar: calendar_v3.Calendar, ignore: IgnoredEvent): Promise<Interval[]> {
  const res = await calendar.events.list(
    { calendarId: "primary", timeMin: ignore.start.toISOString(), timeMax: ignore.end.toISOString(), singleEvents: true, maxResults: 100 },
    TIMEOUT,
  );
  return (res.data.items ?? [])
    .filter((e) => e.status !== "cancelled" && e.transparency !== "transparent" && !isIgnored(ignore, e.id, e.iCalUID))
    .filter((e) => !e.attendees?.some((a) => a.self && a.responseStatus === "declined"))
    .map((e) =>
      // Ganztägige Termine haben keine Uhrzeit, sie belegen die ganze gesuchte Zeit
      e.start?.dateTime && e.end?.dateTime
        ? { start: new Date(e.start.dateTime), end: new Date(e.end.dateTime) }
        : { start: ignore.start, end: ignore.end },
    );
}

export type CreateEventInput = {
  organizerUserId: string;
  calendarId?: string;
  summary: string;
  description?: string;
  start: Date;
  end: Date;
  timeZone: string;
  attendees: { email: string; displayName?: string }[];
  withMeet: boolean;
  location?: string;
  requestId: string;
};

export type CreatedEvent = { eventId: string | null; meetUrl: string | null; uid?: string | null };

/** Legt den Termin im Kalender des Gastgebers an; Google verschickt die Einladungen. */
export async function createGoogleEvent(input: CreateEventInput): Promise<CreatedEvent> {
  const calendar = await calendarFor(input.organizerUserId);
  const res = await calendar.events.insert(
    {
      calendarId: input.calendarId ?? "primary",
      sendUpdates: "all",
      conferenceDataVersion: input.withMeet ? 1 : 0,
      requestBody: {
        summary: input.summary,
        description: input.description,
        location: input.location,
        start: { dateTime: input.start.toISOString(), timeZone: input.timeZone },
        end: { dateTime: input.end.toISOString(), timeZone: input.timeZone },
        attendees: input.attendees,
        conferenceData: input.withMeet
          ? { createRequest: { requestId: input.requestId, conferenceSolutionKey: { type: "hangoutsMeet" } } }
          : undefined,
      },
    },
    { timeout: 20_000 },
  );
  const meetUrl =
    res.data.hangoutLink ??
    res.data.conferenceData?.entryPoints?.find((e) => e.entryPointType === "video")?.uri ??
    null;
  return { eventId: res.data.id ?? null, meetUrl, uid: res.data.iCalUID };
}

export async function cancelGoogleEvent(userId: string, eventId: string, calendarId = "primary") {
  const calendar = await calendarFor(userId);
  try {
    await calendar.events.delete({ calendarId, eventId, sendUpdates: "all" }, TIMEOUT);
  } catch (err) {
    // Hat der Gastgeber den Termin schon selbst gelöscht, ist nichts mehr zu tun
    const { status } = err as { status?: number };
    if (status !== 404 && status !== 410) throw err;
  }
}
