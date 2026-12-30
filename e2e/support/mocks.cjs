/**
 * Simuliert Google, Microsoft, den KI-Assistenten und einen Mailserver im Serverprozess. So laufen die Browser-Tests
 * ohne echte Konten. Wird mit `node --require` vor der App geladen, siehe playwright.config.ts.
 *
 * Der HTTP-Dienst auf MOCK_PORT nimmt die Aufrufe an den Google Kalender an und zeigt den Tests,
 * was passiert ist:
 *   /_test/mails?an=<Adresse>       verschickte Mails als Text
 *   /_test/termine?zugang=<Token>   Termine in den Kalendern dieses Kontos
 *   /_test/aendern?zugang=<Token>&termin=<Kennung>&beginn=<Zeit>
 *                                   verschiebt einen Termin wie die Person selbst im Kalender, ohne `beginn` löscht es ihn
 */
const crypto = require("node:crypto");
const http = require("node:http");
const https = require("node:https");
const net = require("node:net");

const HTTP_PORT = Number(process.env.MOCK_PORT);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const json = (body, status = 200) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

// ---------- Kalender ----------

const TEAM = "team@group.calendar.google.com";
/** Jeder Zugang hat dieselben Kalender. `busyAt`: täglich diese Stunde (UTC) belegt */
const CALENDARS = [
  { id: "primary", name: "Mein Kalender", busyAt: 11, writable: true },
  { id: TEAM, name: "Team", busyAt: 14, writable: true },
  { id: "geburtstage", name: "Geburtstage", busyAt: null, writable: false },
];

/** Angelegte Termine je Zugang */
const events = new Map();
const eventsOf = (token) => events.get(token) ?? events.set(token, new Map()).get(token);
const iso = (ms) => new Date(ms).toISOString();

/** Belegte Zeiten eines Kalenders als [Beginn, Ende, Termin] */
function entries(token, calendarId, from, to) {
  const list = [...eventsOf(token).values()].filter((e) => e.calendar === calendarId).map((e) => [e.startsAt, e.endsAt, e]);
  const hour = CALENDARS.find((c) => c.id === calendarId)?.busyAt;
  if (hour != null) {
    for (let day = Math.floor(from / DAY) * DAY; day < to; day += DAY) list.push([day + hour * HOUR, day + (hour + 1) * HOUR, null]);
  }
  return list.filter(([start, end]) => end > from && start < to).sort((a, b) => a[0] - b[0]);
}

let eventCount = 0;
function addEvent(token, calendar, event) {
  const id = `termin${++eventCount}`;
  const saved = { ...event, id, iCalUID: `${id}@example.com`, iCalUId: `${id}@example.com`, calendar };
  // Outlook schickt Zeiten in UTC ohne „Z“
  const at = ({ dateTime }) => Date.parse(/Z|[+-]\d\d:\d\d$/.test(dateTime) ? dateTime : `${dateTime}Z`);
  eventsOf(token).set(id, { ...saved, startsAt: at(event.start), endsAt: at(event.end), changedAt: Date.now() });
  return saved;
}

/** Die App ändert einen Eintrag. null = Es gibt ihn nicht mehr. */
function updateEvent(token, id, { start, end, ...change }) {
  const event = eventsOf(token).get(id);
  if (!event) return null;
  const at = ({ dateTime }) => Date.parse(/Z|[+-]\d\d:\d\d$/.test(dateTime) ? dateTime : `${dateTime}Z`);
  return Object.assign(event, change, start && { start, end, startsAt: at(start), endsAt: at(end) }, { changedAt: Date.now() });
}

/** Was die Person selbst in ihrem Kalender tut. Verschoben hat sie schon vor einer Stunde. */
function changeEvent(token, id, start) {
  const event = eventsOf(token).get(id);
  if (!start) return eventsOf(token).delete(id);
  const startsAt = Date.parse(start);
  Object.assign(event, { startsAt, endsAt: startsAt + event.endsAt - event.startsAt, changedAt: Date.now() - HOUR });
}

/** Der Eingeladene sagt in seinem eigenen Kalender ab */
const declineEvent = (token, id, email) => Object.assign(eventsOf(token).get(id), { declined: [email] });

async function googleApi({ url, method, token, body }) {
  const { pathname, searchParams } = new URL(url);
  if (pathname.endsWith("/calendarList")) {
    const items = CALENDARS.map(({ id, name, writable }) => ({
      id: id === "primary" ? `${token}@example.com` : id,
      primary: id === "primary" || undefined,
      summary: name,
      accessRole: writable ? "owner" : "reader",
    }));
    return json({ items });
  }
  if (pathname.endsWith("/freeBusy")) {
    const [from, to] = [Date.parse(body.timeMin), Date.parse(body.timeMax)];
    const answer = (id) => (CALENDARS.some((c) => c.id === id) ? { busy: entries(token, id, from, to).map(([start, end]) => ({ start: iso(start), end: iso(end) })) } : { errors: [{ reason: "notFound" }] });
    return json({ calendars: Object.fromEntries(body.items.map(({ id }) => [id, answer(id)])) });
  }
  const calendar = decodeURIComponent(pathname.match(/\/calendars\/([^/]+)/)?.[1] ?? "");
  if (/\/events$/.test(pathname) && method === "GET") {
    const found = entries(token, calendar, Date.parse(searchParams.get("timeMin")), Date.parse(searchParams.get("timeMax")));
    return json({ items: found.map(([start, end, event], i) => event ?? { id: `fest${i}`, iCalUID: `fest${i}`, start: { dateTime: iso(start) }, end: { dateTime: iso(end) } }) });
  }
  if (/\/events$/.test(pathname) && method === "POST") {
    return json({ ...addEvent(token, calendar, body), hangoutLink: body.conferenceData ? "https://meet.google.com/abc-defg-hij" : undefined });
  }
  const eventId = pathname.match(/\/events\/([^/]+)$/)?.[1];
  if (eventId && method === "GET") {
    const event = eventsOf(token).get(eventId);
    // Gelöschte Termine liegen bei Google im Papierkorb
    return json(event ? { status: "confirmed", start: { dateTime: iso(event.startsAt) }, end: { dateTime: iso(event.endsAt) }, updated: iso(event.changedAt), attendees: (event.declined ?? []).map((email) => ({ email, responseStatus: "declined" })) } : { status: "cancelled" });
  }
  if (eventId && method === "PATCH") {
    const event = updateEvent(token, eventId, body);
    return event ? json({ status: "confirmed", id: eventId }) : json({ error: { message: "Not Found" } }, 404);
  }
  if (eventId && method === "DELETE") {
    eventsOf(token).delete(eventId);
    return json({}, 204);
  }
  return json({ error: { message: `Nicht simuliert: ${method} ${pathname}` } }, 501);
}

async function outlookApi(url, init) {
  const { pathname, searchParams } = new URL(url);
  const method = init?.method ?? "GET";
  const token = String(init?.headers?.Authorization ?? "").replace("Bearer ", "");
  const path = pathname.replace("/v1.0/me", "");
  if (path === "/calendars") {
    const owner = { address: `${token}@example.com` };
    return json({ value: CALENDARS.map(({ id, name, writable }) => ({ id, name, canEdit: writable, isDefaultCalendar: id === "primary", owner })) });
  }
  const calendar = decodeURIComponent(path.match(/^\/calendars\/([^/]+)/)?.[1] ?? "primary");
  if (path.endsWith("/calendarView")) {
    const found = entries(token, calendar, Date.parse(searchParams.get("startDateTime")), Date.parse(searchParams.get("endDateTime")));
    return json({ value: found.map(([start, end, event]) => ({ id: event?.id, iCalUId: event?.iCalUId, showAs: "busy", start: { dateTime: iso(start) }, end: { dateTime: iso(end) } })) });
  }
  if (path.endsWith("/events") && method === "POST") {
    const event = JSON.parse(init.body);
    return json({ ...addEvent(token, calendar, event), onlineMeeting: event.isOnlineMeeting ? { joinUrl: "https://teams.microsoft.com/l/meetup-join/test" } : null });
  }
  if (/\/events\/[^/]+$/.test(path) && method === "PATCH") {
    const event = updateEvent(token, path.split("/").pop(), JSON.parse(init.body));
    return event ? json(event) : json({ error: { code: "ErrorItemNotFound" } }, 404);
  }
  if (/\/events\/[^/]+$/.test(path) && method === "GET") {
    const event = eventsOf(token).get(path.split("/").pop());
    if (!event) return json({ error: { code: "ErrorItemNotFound" } }, 404);
    return json({ start: { dateTime: iso(event.startsAt) }, end: { dateTime: iso(event.endsAt) }, lastModifiedDateTime: iso(event.changedAt), attendees: (event.declined ?? []).map((address) => ({ emailAddress: { address }, status: { response: "declined" } })) });
  }
  if (path === "/calendar" || /^\/calendars\/[^/]+$/.test(path)) return json({ id: calendar });
  if (path.endsWith("/cancel")) {
    eventsOf(token).delete(path.split("/").at(-2));
    return json({}, 204);
  }
  return null;
}

// ---------- Anmeldung ----------
// Der Anmelde-Code enthält die Person als base64url-JSON: { sub, email, name }, mit `noCalendar` ohne Zugriff auf den Kalender, mit `onlyRead` nur zum Lesen

const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const TENANT = "11111111-2222-3333-4444-555555555555";

function signedToken(payload) {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const text = `${part({ alg: "RS256", kid: "test", typ: "JWT" })}.${part(payload)}`;
  return `${text}.${crypto.sign("RSA-SHA256", Buffer.from(text), privateKey).toString("base64url")}`;
}

const discovery = (issuer, authorize, token, keys) => ({
  issuer,
  authorization_endpoint: authorize,
  token_endpoint: token,
  userinfo_endpoint: "https://openidconnect.googleapis.com/v1/userinfo", // muss angegeben sein, wird aber nicht benutzt
  jwks_uri: keys,
  id_token_signing_alg_values_supported: ["RS256"],
  code_challenge_methods_supported: ["S256"],
});

async function login(url, readBody) {
  const microsoft = url.includes("microsoftonline.com");
  if (url.includes("openid-configuration")) {
    const base = "https://login.microsoftonline.com/common";
    // Erst für alle Firmen, danach fragt die Bibliothek noch einmal für die Firma der Person
    const issuer = `https://login.microsoftonline.com/${url.includes(TENANT) ? TENANT : "{tenantid}"}/v2.0`;
    return json(
      microsoft
        ? discovery(issuer, `${base}/oauth2/v2.0/authorize`, `${base}/oauth2/v2.0/token`, `${base}/discovery/v2.0/keys`)
        : discovery("https://accounts.google.com", "https://accounts.google.com/o/oauth2/v2/auth", "https://oauth2.googleapis.com/token", "https://www.googleapis.com/oauth2/v3/certs"),
    );
  }
  if (/\/certs$|\/keys$/.test(url)) return json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "test", alg: "RS256", use: "sig" }] });
  if (url.includes("/photos/")) return new Response(null, { status: 404 });
  if (/\/revoke$/.test(url)) return json({});
  if (/\/token$/.test(url)) {
    const body = new URLSearchParams(await readBody());
    // Die Einrichtungsprüfung fragt mit einem erfundenen Code oder ohne Person
    if (body.get("code") === "pruefung") return json({ error: "invalid_grant", error_description: "Malformed auth code." }, 400);
    if (body.get("grant_type") !== "authorization_code") return json({ access_token: body.get("refresh_token"), expires_in: 3599 });
    const person = JSON.parse(Buffer.from(body.get("code"), "base64url").toString());
    const now = Math.floor(Date.now() / 1000);
    return json({
      access_token: `kalender-${person.sub}`,
      refresh_token: `kalender-${person.sub}`,
      expires_in: 3599,
      token_type: "Bearer",
      scope: `openid profile email${person.noCalendar ? "" : microsoft ? " Calendars.ReadWrite" : ` https://www.googleapis.com/auth/calendar.readonly${person.onlyRead ? "" : " https://www.googleapis.com/auth/calendar.events"}`}`,
      id_token: signedToken({
        iss: microsoft ? `https://login.microsoftonline.com/${TENANT}/v2.0` : "https://accounts.google.com",
        tid: microsoft ? TENANT : undefined,
        aud: microsoft ? process.env.AUTH_MICROSOFT_ENTRA_ID_ID : process.env.AUTH_GOOGLE_ID,
        sub: person.sub,
        email: person.email,
        email_verified: microsoft ? undefined : true,
        name: person.name,
        iat: now,
        exp: now + 3600,
      }),
    });
  }
  return null;
}

// ---------- KI-Assistent ----------

let toolUses = 0;
const use = (name, input) => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id: `werkzeug${++toolUses}`, name, input }] });
const say = (text) => ({ stop_reason: "end_turn", content: [{ type: "text", text }] });
const isoDate = (days) => iso(Date.now() + days * DAY).slice(0, 10);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** Tag und Uhrzeit aus „Ich nehme Mo., 11.01., 09:00.“ oder „I’ll take Mon, 11 Jan, 09:00.“ */
function takenTime(text) {
  const german = text.match(/^Ich nehme .*?(\d\d)\.(\d\d)\., (\d\d:\d\d)\.$/);
  if (german) return { day: `${german[2]}-${german[1]}`, time: german[3] };
  const english = text.match(/^I’ll take .*?(\d+) ([A-Z][a-z]{2})[a-z]*,? (\d\d:\d\d)\.$/);
  return english ? { day: `${String(MONTHS.indexOf(english[2]) + 1).padStart(2, "0")}-${english[1].padStart(2, "0")}`, time: english[3] } : null;
}

const ENGLISH = {
  Erstgespräch: "Introductory call",
  "Wir lernen uns kennen.": "We get to know each other.",
  "Worum geht es?": "What is it about?",
  Neubau: "New build",
  Umbau: "Conversion",
  "Bitte bringen Sie Pläne mit.": "Please bring your plans.",
};
/** Übersetzt die Texte eines Meeting-Typs */
const translate = (texts) => ({ target: "EN", translations: texts.map(({ id, text }) => ({ id, text: ENGLISH[text] ?? `Translated ${id}` })) });

/**
 * Ein einfacher Gesprächspartner. Er schlägt für die nächsten zwei Wochen je eine normale und eine freizugebende
 * Zeit vor und bucht, was der Kunde nimmt. Fragen des Gastgebers stellt er vorher der Reihe nach.
 */
function assistant({ messages, system, output_config: output }) {
  if (output?.format) return say(JSON.stringify(translate(JSON.parse(messages[0].content))));
  if (!system) return say("Hallo"); // Einrichtungsprüfung
  const blocks = messages.flatMap((m) => (Array.isArray(m.content) ? m.content : []));
  const results = blocks.filter((b) => b.type === "tool_result").map((b) => JSON.parse(b.content));
  const questions = [...system.matchAll(/^- \[(.+?)\] (.+?) \(/gm)].map(([, id, text]) => ({ id, text }));
  const answered = blocks.filter((b) => b.name === "record_answer").length;
  const chosen = system.match(/schon eine Zeit gewählt: (\S+ \S+) /)?.[1];
  const english = system.includes("Schreib Englisch");
  const { content } = messages.at(-1);
  if (typeof content === "string") {
    const text = content.replace(/^\[.*?\]\n/, ""); // Zeile vom Buchungssystem
    if (text.includes("Stromausfall")) return null;
    const several = text.match(/^Mir passen diese Zeiten: (.+)\.$/)?.[1].split("; ").map((time) => takenTime(`Ich nehme ${time}.`));
    if (several) {
      const days = results.flatMap((r) => r.days ?? []);
      return use("request_host_approval", { starts: several.map(({ day, time }) => `${days.find((d) => d.date.endsWith(`-${day}`)).date} ${time}`), reason: "" });
    }
    const taken = takenTime(text);
    const found = taken && results.flatMap((r) => r.days ?? []).find((d) => d.date.endsWith(`-${taken.day}`));
    if (found) {
      const start = `${found.date} ${taken.time}`;
      return found.approval?.includes(taken.time) ? use("request_host_approval", { starts: [start], reason: "Geht nur früh" }) : use("book_time", { start });
    }
    if (questions.length) return text.startsWith("[") ? say(questions[0].text) : use("record_answer", { question_id: questions[answered].id, answer: text });
    return use("check_availability", { from_date: isoDate(7), to_date: isoDate(14) });
  }
  const result = results.at(-1);
  if (result.days) {
    const first = (kind) => result.days.filter((d) => d[kind]).slice(0, 1).map((d) => `${d.date} ${d[kind][0]}`);
    return use("propose_times", { starts: [...first("regular"), ...first("approval")] });
  }
  if (result.shown) return say(english ? "These times are available:" : "Diese Zeiten sind frei:");
  if (result.saved) return result.missing.length ? say(questions[answered].text) : use("book_time", { start: chosen });
  if (result.booked) return say(english ? "Your appointment is booked." : "Der Termin ist gebucht.");
  if (result.requested) return say(english ? "I have asked the host." : "Ich habe nachgefragt.");
  return say(`Das ging schief: ${result.error}`);
}

const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : (input.url ?? String(input));
  if (url.startsWith("https://api.anthropic.com/")) {
    const answer = assistant(JSON.parse(init.body));
    // 400 wird von der Bibliothek nicht wiederholt
    return answer ? json({ id: "antwort", type: "message", role: "assistant", ...answer }) : json({ type: "error", error: { type: "invalid_request_error", message: "Absichtlicher Fehler" } }, 400);
  }
  if (!/^https:\/\/([\w.-]+\.)?(google\.com|googleapis\.com|microsoftonline\.com|graph\.microsoft\.com)\//.test(url)) return realFetch(input, init);
  const answer = (await login(url, () => new Response(init?.body ?? input.body).text())) ?? (url.includes("graph.microsoft.com") ? await outlookApi(url, init) : null);
  return answer ?? json({ error: `Nicht simuliert: ${url}` }, 501);
};

// Die Kalender-Bibliothek von Google benutzt https statt fetch
const realRequest = https.request;
https.request = function (first, second, third) {
  const options = typeof first === "string" || first instanceof URL ? { ...second, hostname: new URL(first).hostname, path: new URL(first).pathname + new URL(first).search } : first;
  if (!/googleapis\.com$/.test(options.hostname ?? options.host ?? "")) return realRequest.apply(https, arguments);
  const local = { method: options.method, headers: options.headers, path: options.path, host: "127.0.0.1", port: HTTP_PORT };
  return http.request(local, typeof second === "function" ? second : third);
};

// ---------- Mails ----------

const mails = [];
/** Macht aus dem übertragenen Text wieder lesbaren (doppelte Punkte am Zeilenanfang, Umlaute, umbrochene Zeilen) */
const readable = (raw) =>
  Buffer.from(raw.replace(/\r\n\.\./g, "\r\n.").replace(/=\r\n/g, "").replace(/=([0-9A-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16))), "latin1").toString();

net
  .createServer((socket) => {
    let buffer = "";
    let to = [];
    let inMessage = false;
    socket.on("error", () => {});
    socket.write("220 test\r\n");
    socket.on("data", (chunk) => {
      buffer += chunk.toString("latin1");
      for (;;) {
        const end = buffer.indexOf(inMessage ? "\r\n.\r\n" : "\r\n");
        if (end < 0) return;
        const text = buffer.slice(0, end);
        buffer = buffer.slice(end + (inMessage ? 5 : 2));
        if (inMessage) {
          mails.push({ to, text: readable(text) });
          [to, inMessage] = [[], false];
        } else if (/^RCPT TO:/i.test(text)) {
          to.push(text.match(/<(.+)>/)[1].toLowerCase());
        } else if (/^DATA/i.test(text)) {
          inMessage = true;
          socket.write("354 los\r\n");
          continue;
        }
        socket.write(/^QUIT/i.test(text) ? "221 ende\r\n" : "250 ok\r\n");
      }
    });
  })
  .listen(Number(process.env.SMTP_PORT), "127.0.0.1");

// ---------- Dienst für Kalender-Aufrufe und Tests ----------

http
  .createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const { pathname, searchParams } = new URL(req.url, "http://127.0.0.1");
    let answer;
    if (pathname === "/_test/mails") answer = json(mails.filter((m) => m.to.includes(searchParams.get("an")?.toLowerCase())).map((m) => m.text));
    else if (pathname === "/_test/termine") answer = json([...eventsOf(searchParams.get("zugang")).values()]);
    else if (pathname === "/_test/absagen") answer = json(declineEvent(searchParams.get("zugang"), searchParams.get("termin"), searchParams.get("email")));
    else if (pathname === "/_test/aendern") answer = json(changeEvent(searchParams.get("zugang"), searchParams.get("termin"), searchParams.get("beginn")) ?? null);
    else {
      const text = Buffer.concat(chunks).toString();
      answer = await googleApi({
        url: `https://www.googleapis.com${req.url}`,
        method: req.method,
        token: String(req.headers.authorization ?? "").replace("Bearer ", ""),
        body: text ? JSON.parse(text) : null,
      });
    }
    res.writeHead(answer.status, { "content-type": "application/json" });
    res.end(await answer.text());
  })
  .listen(HTTP_PORT, "127.0.0.1");
