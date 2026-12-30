import { auth, calendar as googleCalendar, type calendar_v3 } from "@googleapis/calendar";
import type { Account } from "@prisma/client";
import { db } from "@/lib/db";
import type { Interval } from "@/lib/availability";
import { PRIMARY } from "@/lib/calendarAccounts";
import { CalendarProblem, inDoubt } from "@/lib/calendarProblems";
import { cutOut, isIgnored, type IgnoredEvent } from "@/lib/ignoredEvent";
import { retryAfterMs, withPatience, type Setback } from "@/lib/secondTry";
import { decryptSecret, encryptSecret } from "@/lib/security/crypto";

/** Kalender-Zugriff für ein Konto, mit automatischer Token-Erneuerung und Speicherung. */
function clientFor(account: Account): calendar_v3.Calendar {
  if (!account.refresh_token && !account.access_token) throw new CalendarProblem("access", "Für dieses Google-Konto ist kein Zugang gespeichert");
  const client = new auth.OAuth2(process.env.AUTH_GOOGLE_ID, process.env.AUTH_GOOGLE_SECRET);
  client.setCredentials({
    access_token: decryptSecret(account.access_token) ?? undefined,
    refresh_token: decryptSecret(account.refresh_token) ?? undefined,
    expiry_date: account.expires_at ? account.expires_at * 1000 : undefined,
  });
  client.on("tokens", (tokens) => {
    db.account
      .update({
        where: { provider_providerAccountId: { provider: account.provider, providerAccountId: account.providerAccountId } },
        data: {
          access_token: encryptSecret(tokens.access_token) ?? undefined,
          refresh_token: encryptSecret(tokens.refresh_token) ?? undefined,
          expires_at: tokens.expiry_date ? Math.floor(tokens.expiry_date / 1000) : undefined,
        },
      })
      .catch((err) => console.error("[google] Neues Token nicht gespeichert", err));
  });
  return googleCalendar({ version: "v3", auth: client });
}

type GoogleError = {
  status?: number;
  message?: string;
  response?: { headers?: Headers; data?: { error?: string | { errors?: { reason?: string }[]; status?: string } } };
};

const hasReason = ({ response }: GoogleError, reason: RegExp) => {
  const error = response?.data?.error;
  return typeof error === "object" && !!error.errors?.some((e) => reason.test(e.reason ?? ""));
};

/** Muss die Person das Konto neu verbinden, oder ist es nur eine Störung? */
function accessLost(err: unknown): boolean {
  const { status, message, response } = err as GoogleError;
  if (response?.data?.error === "invalid_grant" || message === "No refresh token is set.") return true;
  // 403 heißt auch „zu viele Anfragen“, das vergeht wieder
  return status === 401 || (status === 403 && hasReason(err as GoogleError, /insufficient/i));
}

const setback = (err: unknown): Setback => ({
  throttled: statusOf(err) === 429 || (statusOf(err) === 403 && hasReason(err as GoogleError, /rateLimitExceeded/i)),
  retryAfterMs: retryAfterMs((err as GoogleError).response?.headers?.get?.("retry-after")),
});

/** Fragt Google. Kommen gerade zu viele Anfragen oder gibt es eine kurze Störung, versucht sie es noch einmal. */
async function request<T>(work: () => Promise<{ data: T }>, { repeatable = true } = {}): Promise<T> {
  const ask = async () => {
    try {
      return (await work()).data;
    } catch (err) {
      if (accessLost(err)) throw new CalendarProblem("access", "Google erlaubt keinen Zugriff auf den Kalender mehr", { cause: err });
      throw err;
    }
  };
  return withPatience(ask, { repeatable, setback });
}

const statusOf = (err: unknown) => (err as { status?: number }).status;
/** Wiederholen übernimmt `request`. Die Bibliothek würde nach jeder abgelaufenen Wartezeit noch zweimal so lange warten. */
const OPTIONS = { timeout: 10_000, retry: false };

/** Lesen darf die App vielleicht, eintragen nicht: Beim Verbinden fehlte ein Häkchen, oder der Kalender ist nur zum Lesen freigegeben. */
function mayNotWrite(err: unknown): boolean {
  const cause = (err instanceof CalendarProblem ? err.cause : err) as GoogleError;
  return cause.status === 403 && hasReason(cause, /insufficient|requiredAccessLevel/i);
}

export type CalendarInfo = { id: string; name: string; writable: boolean };

/** Alle Kalender des Kontos, deren Belegt-Zeiten die App lesen darf, der Hauptkalender zuerst */
export async function listGoogleCalendars(account: Account): Promise<{ email: string | null; calendars: CalendarInfo[] }> {
  const client = clientFor(account);
  const { items = [] } = await request(() => client.calendarList.list({ minAccessRole: "freeBusyReader", maxResults: 250 }, OPTIONS));
  const primary = items.find((c) => c.primary);
  return {
    // Der Hauptkalender heißt bei Google wie die Adresse des Kontos
    email: primary?.id ?? null,
    calendars: [...items]
      .sort((a, b) => Number(!!b.primary) - Number(!!a.primary))
      .filter((c) => c.id)
      .map((c) => ({
        id: c.primary ? PRIMARY : c.id!,
        name: c.summaryOverride ?? c.summary ?? c.id!,
        // „writerWithoutPrivateAccess“ sieht private Termine nicht im Einzelnen, darf aber eintragen
        writable: c.accessRole === "owner" || !!c.accessRole?.startsWith("writer"),
      })),
  };
}

/** Belegt-Zeiten aus diesen Kalendern. Mit `ignore` zählt dieser eine Termin nicht als belegt. */
export async function getGoogleBusy(account: Account, calendarIds: string[], timeMin: Date, timeMax: Date, ignore?: IgnoredEvent): Promise<Interval[]> {
  const client = clientFor(account);
  const inTheWay = ignore && ignore.start < timeMax && ignore.end > timeMin ? ignore : null;
  const [freebusy, ...others] = await Promise.all([
    request(() =>
      client.freebusy.query({ requestBody: { timeMin: timeMin.toISOString(), timeMax: timeMax.toISOString(), items: calendarIds.map((id) => ({ id })) } }, OPTIONS),
    ),
    ...calendarIds.map((id) => (inTheWay ? otherEvents(client, id, inTheWay) : null)),
  ]);
  return calendarIds.flatMap((id, i) => {
    const answer = freebusy.calendars?.[id];
    // Google meldet Fehler einzelner Kalender in einer sonst erfolgreichen Antwort. Das darf nicht wie "alles frei" aussehen.
    if (!answer || answer.errors?.length) {
      const reason = answer?.errors?.map((e) => e.reason).join(", ") ?? "keine Antwort";
      if (reason.includes("notFound")) throw new CalendarProblem("calendar", `Google-Kalender ${id} nicht lesbar: ${reason}`);
      throw new Error(`Google-Kalender ${id} nicht lesbar: ${reason}`);
    }
    const busy = (answer.busy ?? []).filter((b) => b.start && b.end).map((b) => ({ start: new Date(b.start!), end: new Date(b.end!) }));
    const rest = others[i];
    return rest && inTheWay ? [...cutOut(busy, inTheWay), ...rest] : busy;
  });
}

/**
 * Alles, was zur Zeit eines Termins sonst noch im Kalender steht. Nötig, weil Google Belegt-Zeiten
 * zusammenfasst: ein zweiter Termin zur selben Zeit ist darin nicht zu erkennen.
 * `null`: Der Kalender zeigt der Person nur frei oder belegt, dann bleibt es bei den Belegt-Zeiten.
 */
async function otherEvents(client: calendar_v3.Calendar, calendarId: string, ignore: IgnoredEvent): Promise<Interval[] | null> {
  let items: calendar_v3.Schema$Event[];
  try {
    // Nur was zum Belegen zählt. Titel und Notizen fremder Termine gehen die App nichts an.
    const fields = "items(id,iCalUID,status,transparency,start,end,attendees(self,responseStatus))";
    const query = { calendarId, timeMin: ignore.start.toISOString(), timeMax: ignore.end.toISOString(), singleEvents: true, maxResults: 100, fields };
    items = (await request(() => client.events.list(query, OPTIONS))).items ?? [];
  } catch (err) {
    if (calendarId !== PRIMARY && [403, 404].includes(statusOf(err) ?? 0)) return null;
    throw err;
  }
  return items
    .filter((e) => e.status !== "cancelled" && e.transparency !== "transparent" && !isIgnored(ignore, e.id, e.iCalUID))
    .filter((e) => !e.attendees?.some((a) => a.self && a.responseStatus === "declined"))
    .map((e) =>
      // Ganztägige Termine haben keine Uhrzeit, sie belegen die ganze gesuchte Zeit
      e.start?.dateTime && e.end?.dateTime
        ? { start: new Date(e.start.dateTime), end: new Date(e.end.dateTime) }
        : { start: ignore.start, end: ignore.end },
    );
}

export type NewEvent = {
  summary: string;
  description?: string;
  start: Date;
  end: Date;
  timeZone: string;
  attendees: { email: string; displayName?: string }[];
  withMeet: boolean;
  location?: string;
  /** Eindeutige Kennung aus Ziffern und den Buchstaben a bis f. Geht die Antwort verloren, findet sich der Eintrag damit wieder. */
  requestId: string;
  /** Google verschickt keine Einladungen, der Kunde erfährt davon anders. Outlook lädt immer ein. */
  quiet?: boolean;
  /** Ein früherer Anlauf wurde abgebrochen. Vielleicht steht der Eintrag schon dort. */
  resumed?: boolean;
};

/** Google liest HTML in der Beschreibung. Hier ist alles gewöhnlicher Text, auch das, was Kunden schreiben: Mit einem Leerzeichen dahinter ist „<“ kein Anfang eines Tags mehr. */
const plain = (text?: string) => text?.replace(/<(?=[a-z/!?])/gi, "< ");

export type CreatedEvent = { eventId: string | null; meetUrl: string | null; uid?: string | null };

/**
 * Legt den Termin im Kalender des Gastgebers an; die Einladungen verschickt Google. Die Kennung des Eintrags kommt von uns:
 * Bleibt die Antwort aus, darf ein zweiter Versuch deshalb nichts doppelt anlegen.
 */
export async function createGoogleEvent(account: Account, calendarId: string, event: NewEvent): Promise<CreatedEvent> {
  const client = clientFor(account);
  const id = event.requestId;
  const insert = () =>
    request(() =>
      client.events.insert(
        {
          calendarId,
          sendUpdates: event.quiet ? "none" : "all",
          conferenceDataVersion: event.withMeet ? 1 : 0,
          requestBody: {
            id,
            summary: event.summary,
            description: plain(event.description),
            location: event.location,
            start: { dateTime: event.start.toISOString(), timeZone: event.timeZone },
            end: { dateTime: event.end.toISOString(), timeZone: event.timeZone },
            attendees: event.attendees,
            conferenceData: event.withMeet ? { createRequest: { requestId: id, conferenceSolutionKey: { type: "hangoutsMeet" } } } : undefined,
          },
        },
        { ...OPTIONS, timeout: 12_000 },
      ),
      { repeatable: false },
    );
  const again = (err: unknown) => {
    if (inDoubt(err)) return insert();
    throw err;
  };
  const created = await insert().catch(again).catch((err) => {
    // Den Eintrag gibt es schon: Ein früherer Versuch hatte doch geklappt, vielleicht vor einem Absturz der App
    if (statusOf(err) === 409) return request(() => client.events.get({ calendarId, eventId: id }, OPTIONS));
    if (mayNotWrite(err)) throw new CalendarProblem("write", `In den Google-Kalender ${calendarId} lässt sich nichts eintragen`, { cause: err });
    throw err;
  });
  const meetUrl = created.hangoutLink ?? created.conferenceData?.entryPoints?.find((e) => e.entryPointType === "video")?.uri ?? null;
  return { eventId: created.id ?? null, meetUrl, uid: created.iCalUID };
}

/** Was sich an einem Eintrag ändern soll. Eine neue Zeit erfahren die anderen Gastgeber vom Kalender, einen neuen Titel nicht. */
export type EventChange = { summary?: string; time?: { start: Date; end: Date; timeZone: string } };

/** Ändert einen Eintrag. false = Er wurde im Kalender gelöscht. */
export async function updateGoogleEvent(account: Account, calendarId: string, eventId: string, { summary, time }: EventChange): Promise<boolean> {
  const client = clientFor(account);
  const at = (date: Date) => ({ dateTime: date.toISOString(), timeZone: time!.timeZone });
  const requestBody = { summary, ...(time ? { start: at(time.start), end: at(time.end) } : {}) };
  try {
    const { status } = await request(() => client.events.patch({ calendarId, eventId, sendUpdates: time ? "all" : "none", requestBody }, OPTIONS));
    return status !== "cancelled";
  } catch (err) {
    if ([404, 410].includes(statusOf(err) ?? 0)) return false;
    throw err;
  }
}

/** Wann ein Termin gerade im Kalender steht. Ganztägige haben keine Uhrzeit. */
export type EventTime = {
  start: Date | null;
  end: Date | null;
  changedAt: Date | null;
  /** Adressen der Eingeladenen, die in ihrem eigenen Kalender abgesagt haben */
  declined?: string[];
};

/** Sieht nach, wann ein Termin im Kalender steht. `null`: Er wurde dort gelöscht. */
export async function findGoogleEvent(account: Account, calendarId: string, eventId: string): Promise<EventTime | null> {
  const client = clientFor(account);
  const date = (value?: string | null) => (value ? new Date(value) : null);
  try {
    const { status, start, end, updated, attendees = [] } = await request(() => client.events.get({ calendarId, eventId, fields: "status,start,end,updated,attendees(email,responseStatus)" }, OPTIONS));
    if (status === "cancelled") return null;
    const declined = attendees.flatMap((a) => (a.email && a.responseStatus === "declined" ? [a.email] : []));
    return { start: date(start?.dateTime), end: date(end?.dateTime), changedAt: date(updated), declined };
  } catch (err) {
    if (![404, 410].includes(statusOf(err) ?? 0)) throw err;
  }
  // Fehlt gleich der ganze Kalender, hat niemand den Termin gelöscht
  try {
    await request(() => client.calendars.get({ calendarId, fields: "id" }, OPTIONS));
  } catch (err) {
    throw statusOf(err) === 404 ? new CalendarProblem("calendar", `Google-Kalender ${calendarId} gibt es nicht mehr`, { cause: err }) : err;
  }
  return null;
}

/** Löscht einen Eintrag. `quiet`: Google sagt den Eingeladenen nicht einzeln ab. */
export async function cancelGoogleEvent(account: Account, calendarId: string, eventId: string, quiet = false) {
  const client = clientFor(account);
  try {
    await request(() => client.events.delete({ calendarId, eventId, sendUpdates: quiet ? "none" : "all" }, OPTIONS));
  } catch (err) {
    // Hat der Gastgeber den Termin schon selbst gelöscht, ist nichts mehr zu tun
    if (![404, 410].includes(statusOf(err) ?? 0)) throw err;
  }
}

/** Gibt den Zugriff bei Google zurück. Klappt das nicht, bleibt er dort stehen, bis ihn die Person selbst entzieht. */
export async function revokeGoogleAccess(account: Account) {
  const token = decryptSecret(account.refresh_token) ?? decryptSecret(account.access_token);
  if (!token) return;
  const res = await fetch("https://oauth2.googleapis.com/revoke", { method: "POST", body: new URLSearchParams({ token }), signal: AbortSignal.timeout(5000) });
  // 400: Das Token galt schon nicht mehr
  if (!res.ok && res.status !== 400) throw new Error(`Google: Zugriff nicht zurückgegeben (${res.status})`);
}
