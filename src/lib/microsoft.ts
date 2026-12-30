import type { Account } from "@prisma/client";
import { db } from "@/lib/db";
import type { Interval } from "@/lib/availability";
import { PRIMARY } from "@/lib/calendarAccounts";
import { CalendarProblem, inDoubt } from "@/lib/calendarProblems";
import type { CalendarInfo, CreatedEvent, EventChange, EventTime, NewEvent } from "@/lib/google";
import { isIgnored, type IgnoredEvent } from "@/lib/ignoredEvent";
import { atMost } from "@/lib/parallel";
import { retryAfterMs, withPatience } from "@/lib/secondTry";
import { decryptSecret, encryptSecret } from "@/lib/security/crypto";

/**
 * Microsoft 365 / Outlook über Microsoft Graph.
 * Der Login läuft über Auth.js (Provider "microsoft-entra-id"); hier werden die
 * gespeicherten Tokens benutzt und bei Bedarf erneuert.
 */
export const MS_SCOPES = "openid profile email offline_access User.Read Calendars.ReadWrite";
const GRAPH = "https://graph.microsoft.com/v1.0";
/** Mehr gleichzeitige Anfragen an dasselbe Postfach weist Outlook ab, egal von welchem Kunden sie kommen */
const PER_MAILBOX = 4;
/** So lange darf eine Anfrage dauern, und so lange wartet sie höchstens darauf, dass ein Platz frei wird */
const TIMEOUT_MS = 10_000;

function tenant() {
  const m = /microsoftonline\.com\/([^/]+)\/v2\.0/.exec(process.env.AUTH_MICROSOFT_ENTRA_ID_ISSUER ?? "");
  return m?.[1] ?? "common";
}

export const microsoftTokenUrl = () => `https://login.microsoftonline.com/${tenant()}/oauth2/v2.0/token`;

/** Laufende Erneuerungen, damit gleichzeitige Anfragen nicht jede ihr eigenes Token holen */
const renewals = new Map<string, Promise<string>>();

async function accessToken(account: Account): Promise<string> {
  const valid = account.access_token && account.expires_at && account.expires_at * 1000 > Date.now() + 60_000;
  if (valid) return decryptSecret(account.access_token!)!;
  const key = account.providerAccountId;
  let renewal = renewals.get(key);
  if (!renewal) {
    renewal = renew(account).finally(() => renewals.delete(key));
    renewals.set(key, renewal);
  }
  return renewal;
}

/** Diese Antworten bedeuten: Nur eine neue Anmeldung hilft. Alles andere vergeht von selbst oder liegt an der Einrichtung des Servers. */
const LOGIN_NEEDED = ["invalid_grant", "interaction_required", "consent_required", "login_required"];

async function renew(account: Account): Promise<string> {
  if (!account.refresh_token) throw new CalendarProblem("access", "Microsoft-Anmeldung abgelaufen, bitte neu anmelden");
  const res = await fetch(microsoftTokenUrl(), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.AUTH_MICROSOFT_ENTRA_ID_ID ?? "",
      client_secret: process.env.AUTH_MICROSOFT_ENTRA_ID_SECRET ?? "",
      grant_type: "refresh_token",
      refresh_token: decryptSecret(account.refresh_token)!,
      scope: MS_SCOPES,
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const json = (await res.json()) as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!res.ok || !json.access_token) {
    const message = `Microsoft-Token konnte nicht erneuert werden: ${json.error_description ?? res.status}`;
    throw LOGIN_NEEDED.includes(json.error ?? "") ? new CalendarProblem("access", message) : new Error(message);
  }
  await db.account.update({
    where: { provider_providerAccountId: { provider: account.provider, providerAccountId: account.providerAccountId } },
    data: {
      access_token: encryptSecret(json.access_token),
      refresh_token: json.refresh_token ? encryptSecret(json.refresh_token) : account.refresh_token,
      expires_at: Math.floor(Date.now() / 1000) + (json.expires_in ?? 3600),
    },
  });
  return json.access_token;
}

/** Fragt Outlook. Kommen gerade zu viele Anfragen oder gibt es eine kurze Störung, versucht sie es noch einmal. */
function graph<T>(account: Account, path: string, init: RequestInit = {}): Promise<T> {
  return withPatience(() => atMost(PER_MAILBOX, account.providerAccountId, TIMEOUT_MS, () => ask<T>(account, path, init)), {
    repeatable: init.method !== "POST",
    setback: (err) => ({ throttled: statusOf(err) === 429, retryAfterMs: (err as { retryAfterMs?: number }).retryAfterMs }),
  });
}

async function ask<T>(account: Account, path: string, init: RequestInit): Promise<T> {
  const res = await fetch(`${GRAPH}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${await accessToken(account)}`,
      "Content-Type": "application/json",
      Prefer: 'outlook.timezone="UTC"',
      ...(init.headers ?? {}),
    },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const message = `Graph ${init.method ?? "GET"} ${path}: ${res.status} ${text.slice(0, 300)}`;
    // Ein nur zum Lesen freigegebener Kalender lehnt erst das Eintragen ab
    if (res.status === 401 || res.status === 403) throw new CalendarProblem(res.status === 403 && init.method ? "write" : "access", message);
    throw Object.assign(new Error(message), { status: res.status, retryAfterMs: retryAfterMs(res.headers.get("Retry-After")) });
  }
  return (res.status === 202 || res.status === 204 ? undefined : await res.json()) as T;
}

const statusOf = (err: unknown) => (err as { status?: number }).status;
/** Der Hauptkalender liegt direkt unter „/me“ */
const inCalendar = (id: string) => (id === PRIMARY ? "/me" : `/me/calendars/${encodeURIComponent(id)}`);

type GraphCalendar = { id: string; name?: string; canEdit?: boolean; isDefaultCalendar?: boolean; owner?: { address?: string } };

/** Alle Kalender des Kontos, der Hauptkalender zuerst */
export async function listMicrosoftCalendars(account: Account): Promise<{ email: string | null; calendars: CalendarInfo[] }> {
  const { value } = await graph<{ value: GraphCalendar[] }>(account, "/me/calendars?$select=id,name,canEdit,isDefaultCalendar,owner&$top=100");
  return {
    email: value.find((c) => c.isDefaultCalendar)?.owner?.address ?? null,
    calendars: [...value]
      .sort((a, b) => Number(!!b.isDefaultCalendar) - Number(!!a.isDefaultCalendar))
      .map((c) => ({ id: c.isDefaultCalendar ? PRIMARY : c.id, name: c.name ?? "Kalender", writable: c.canEdit === true })),
  };
}

/** Graph liefert UTC-Zeiten ohne "Z". */
const utc = (s: string) => new Date(/[zZ]|[+-]\d\d:\d\d$/.test(s) ? s : `${s}Z`);

type CalendarViewItem = {
  id?: string;
  iCalUId?: string;
  showAs?: string;
  isCancelled?: boolean;
  start: { dateTime: string };
  end: { dateTime: string };
};

/** Belegt-Zeiten aus diesen Kalendern (alles außer "frei"). Mit `ignore` zählt dieser eine Termin nicht als belegt. */
export async function getMicrosoftBusy(account: Account, calendarIds: string[], timeMin: Date, timeMax: Date, ignore?: IgnoredEvent): Promise<Interval[]> {
  return (await Promise.all(calendarIds.map((id) => calendarView(account, id, timeMin, timeMax, ignore)))).flat();
}

async function calendarView(account: Account, calendarId: string, timeMin: Date, timeMax: Date, ignore?: IgnoredEvent): Promise<Interval[]> {
  const busy: Interval[] = [];
  let path: string | null =
    `${inCalendar(calendarId)}/calendarView?startDateTime=${encodeURIComponent(timeMin.toISOString())}` +
    `&endDateTime=${encodeURIComponent(timeMax.toISOString())}&$select=id,iCalUId,showAs,isCancelled,start,end&$top=200`;
  for (let page = 0; path && page < 10; page++) {
    let res: { value: CalendarViewItem[]; "@odata.nextLink"?: string };
    try {
      res = await graph(account, path);
    } catch (err) {
      if (statusOf(err) === 404) throw new CalendarProblem("calendar", `Outlook-Kalender ${calendarId} gibt es nicht mehr`, { cause: err });
      throw err;
    }
    for (const e of res.value) {
      if (e.isCancelled || e.showAs === "free" || e.showAs === "workingElsewhere") continue;
      if (ignore && isIgnored(ignore, e.id, e.iCalUId)) continue;
      busy.push({ start: utc(e.start.dateTime), end: utc(e.end.dateTime) });
    }
    path = res["@odata.nextLink"]?.replace(GRAPH, "") ?? null;
  }
  return busy;
}

const graphTime = (date: Date) => ({ dateTime: date.toISOString().replace("Z", ""), timeZone: "UTC" });

type GraphEvent = { id: string; iCalUId?: string; onlineMeeting?: { joinUrl?: string } | null; webLink?: string };

/** Termin im Outlook-Kalender anlegen; Outlook verschickt die Einladungen. Mit Video = Teams-Link. */
export async function createMicrosoftEvent(account: Account, calendarId: string, event: NewEvent): Promise<CreatedEvent> {
  const create = (online: boolean) =>
    graph<GraphEvent>(account, `${inCalendar(calendarId)}/events`, {
      method: "POST",
      body: JSON.stringify({
        subject: event.summary,
        body: { contentType: "text", content: event.description ?? "" },
        start: graphTime(event.start),
        end: graphTime(event.end),
        location: event.location ? { displayName: event.location } : undefined,
        attendees: event.attendees.map((a) => ({ emailAddress: { address: a.email, name: a.displayName }, type: "required" })),
        isOnlineMeeting: online,
        onlineMeetingProvider: online ? "teamsForBusiness" : undefined,
        transactionId: event.requestId,
      }),
    });
  const existing = async () => {
    const id = await findLostMicrosoftEvent(account, calendarId, event.requestId, event.start, event.end);
    return id && graph<GraphEvent>(account, `${inCalendar(calendarId)}/events/${encodeURIComponent(id)}?$select=id,iCalUId,onlineMeeting`);
  };
  const before = event.resumed && (await existing());
  const created = before || await create(event.withMeet).catch(async (err) => {
    // Bleibt die Antwort aus, legt Microsoft beim zweiten Versuch mit derselben `transactionId` nichts doppelt an
    if (inDoubt(err)) return create(event.withMeet);
    // Private Microsoft-Konten können keine Teams-Besprechungen anlegen: dann ohne Online-Meeting
    if (!event.withMeet || statusOf(err) !== 400) throw err;
    return create(false);
  });
  return { eventId: created.id, meetUrl: created.onlineMeeting?.joinUrl ?? null, uid: created.iCalUId };
}

/** Ändert einen Eintrag. false = Er wurde im Kalender gelöscht. Der Text bleibt, denn in ihm stehen die Einwahldaten von Teams. */
export async function updateMicrosoftEvent(account: Account, calendarId: string, eventId: string, { summary, time }: EventChange): Promise<boolean> {
  try {
    await graph(account, `${inCalendar(calendarId)}/events/${encodeURIComponent(eventId)}`, {
      method: "PATCH",
      body: JSON.stringify({ subject: summary, ...(time ? { start: graphTime(time.start), end: graphTime(time.end) } : {}) }),
    });
    return true;
  } catch (err) {
    if (statusOf(err) === 404) return false;
    throw err;
  }
}

type GraphTime = {
  start: { dateTime: string };
  end: { dateTime: string };
  isAllDay?: boolean;
  isCancelled?: boolean;
  lastModifiedDateTime?: string;
  attendees?: { emailAddress?: { address?: string }; status?: { response?: string } }[];
};

/** Sieht nach, wann ein Termin im Kalender steht. `null`: Er wurde dort gelöscht. */
export async function findMicrosoftEvent(account: Account, calendarId: string, eventId: string): Promise<EventTime | null> {
  try {
    const e = await graph<GraphTime>(account, `${inCalendar(calendarId)}/events/${encodeURIComponent(eventId)}?$select=start,end,isAllDay,isCancelled,lastModifiedDateTime,attendees`);
    if (e.isCancelled) return null;
    return {
      start: e.isAllDay ? null : utc(e.start.dateTime),
      end: e.isAllDay ? null : utc(e.end.dateTime),
      changedAt: e.lastModifiedDateTime ? new Date(e.lastModifiedDateTime) : null,
      declined: (e.attendees ?? []).flatMap((a) => (a.emailAddress?.address && a.status?.response === "declined" ? [a.emailAddress.address] : [])),
    };
  } catch (err) {
    if (statusOf(err) !== 404) throw err;
  }
  // Fehlt gleich der ganze Kalender, hat niemand den Termin gelöscht
  try {
    await graph(account, `${calendarId === PRIMARY ? "/me/calendar" : inCalendar(calendarId)}?$select=id`);
  } catch (err) {
    throw statusOf(err) === 404 ? new CalendarProblem("calendar", `Outlook-Kalender ${calendarId} gibt es nicht mehr`, { cause: err }) : err;
  }
  return null;
}

/** Sucht den Eintrag, zu dem beim Anlegen keine Antwort kam. Filtern lässt sich nach der `transactionId` nicht, deshalb über die Zeit. */
export async function findLostMicrosoftEvent(account: Account, calendarId: string, requestId: string, start: Date, end: Date): Promise<string | null> {
  const range = `startDateTime=${encodeURIComponent(start.toISOString())}&endDateTime=${encodeURIComponent(end.toISOString())}`;
  const { value } = await graph<{ value: { id: string; transactionId?: string }[] }>(account, `${inCalendar(calendarId)}/calendarView?${range}&$select=id,transactionId&$top=200`);
  return value.find((e) => e.transactionId === requestId)?.id ?? null;
}

export async function cancelMicrosoftEvent(account: Account, calendarId: string, eventId: string) {
  // Der Weg über den Kalender klappt auch, wenn er einem Kollegen gehört und nur freigegeben ist
  const path = `${inCalendar(calendarId)}/events/${encodeURIComponent(eventId)}`;
  const cancel = graph(account, `${path}/cancel`, { method: "POST", body: JSON.stringify({ comment: "Der Termin wurde abgesagt." }) });
  try {
    // Absagen lässt sich nur eine Besprechung. Ein Termin ohne Eingeladene wird einfach gelöscht, zum Beispiel der eines Kunden ohne E-Mail-Adresse.
    await cancel.catch((err) => {
      if (statusOf(err) !== 400) throw err;
      return graph(account, path, { method: "DELETE" });
    });
  } catch (err) {
    // Hat der Gastgeber den Termin schon selbst gelöscht, ist nichts mehr zu tun
    if (statusOf(err) !== 404) throw err;
  }
}
