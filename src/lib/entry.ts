import type { Language, SchedulingMode } from "@prisma/client";
import { auth } from "@/auth";
import { at, noteBooking } from "@/lib/activity";
import { answersFrom } from "@/lib/answersFrom";
import { MAX_PERIOD_DAYS, withDuration } from "@/lib/bookable";
import { createBooking, rescheduleBooking } from "@/lib/booking";
import { findAppointment, type BookingDetails } from "@/lib/bookingEffects";
import { visibleBookings, type Access } from "@/lib/bookingFilter";
import type { Actor } from "@/lib/bookingMails";
import { getBusy } from "@/lib/calendar";
import { db } from "@/lib/db";
import { UserError } from "@/lib/formAction";
import { sessionsBetween } from "@/lib/group";
import { moveGroup, movedGroup, typeForGroup } from "@/lib/groupActions";
import { askedQuestions, collectAnswers, parseIntake, storedAnswers } from "@/lib/intake";
import { isPhone } from "@/lib/phone";
import { isGroup } from "@/lib/seats";
import { enterSeries } from "@/lib/series";
import { MAX_SERIES } from "@/lib/seriesDates";
import { canManage, mayEdit } from "@/lib/session";
import { atAnyTime, loadEventTypeForTeam, loadEventTypeOf, onlyAt, withoutCustomerRules, type LoadedEventType } from "@/lib/slots";
import { CustomerError, errorTexts } from "@/lib/texts/errors";
import { both } from "@/lib/texts/team";
import { chooseLanguage, readLanguage } from "@/lib/texts/voice";
import { companySchema, answersSchema, emailSchema, instantSchema, nameSchema } from "@/lib/validation";

/**
 * Termine, die das Team selbst einträgt oder verschiebt, zum Beispiel für jemanden am Telefon. Die Regeln für Kunden
 * gelten dabei nicht, auch eine Uhrzeit am Abend oder am Feiertag geht. Nur doppelt belegt wird niemand.
 */

const DAY = 86_400_000;
const STEP = 5 * 60_000;

type Team = { mode: SchedulingMode; hosts: { userId: string }[] };

/** Alle, bei denen ein Termin dieser Art stattfinden kann */
const everyone = ({ mode, hosts }: Team) => (mode === "SINGLE" ? hosts.slice(0, 1) : hosts).map((h) => h.userId);

/** Nimmt diese Person solche Termine an? */
export const offeredBy = (et: Team, userId: string) => everyone(et).includes(userId);

/** Für wen darf jemand eintragen? Inhaber und Admins für alle, die den Meeting-Typ anbieten, sonst nur, wer selbst dazugehört. */
export function hostsFor(et: Team, userId: string, role: string): string[] {
  const { mode } = et;
  const ids = everyone(et);
  if (canManage(role)) return ids;
  if (!ids.includes(userId)) return [];
  return mode === "ROUND_ROBIN" ? [userId] : ids;
}

/** Meeting-Typen, für die jemand Termine eintragen darf, auch pausierte */
export async function enterableTypes(organizationId: string, userId: string, role: string) {
  const types = await db.eventType.findMany({
    where: { organizationId, archivedAt: null },
    select: { slug: true, title: true, active: true, mode: true, hosts: { orderBy: { id: "asc" }, select: { userId: true } } },
    orderBy: [{ active: "desc" }, { createdAt: "asc" }],
  });
  return types.filter((et) => hostsFor(et, userId, role).length > 0);
}

/** Seite, um jemanden in diesen Gruppentermin einzutragen. null = nicht erlaubt */
export function joinPath(et: Team & { slug: string }, session: { hostId: string; startTime: Date }, userId: string, role: string) {
  const allowed = hostsFor(et, userId, role);
  const own = allowed.includes(session.hostId);
  // Wer nur für sich selbst eintragen darf, kommt an den Termin einer Vertretung nicht heran
  if (!allowed.length || (!own && allowed.length < everyone(et).length)) return null;
  const query = new URLSearchParams({ typ: et.slug, start: session.startTime.toISOString() });
  if (own && et.mode === "ROUND_ROBIN") query.set("bei", session.hostId);
  return `/dashboard/bookings/neu?${query}`;
}

/** Der Meeting-Typ mit den Gastgebern, unter denen gewählt wird. `hostId` wählt einen davon. null = nicht erlaubt */
function forHosts(et: LoadedEventType, allowed: string[], hostId?: string): LoadedEventType | null {
  const chosen = hostId ? allowed.filter((id) => id === hostId) : allowed;
  if (!chosen.length) return null;
  // Ohne Einschränkung kommen auch Gruppentermine in Frage, die gerade jemand vertritt
  const sessionsOf = chosen.length < everyone(et).length ? chosen : undefined;
  return { ...onlyAt(et, chosen), sessionsOf };
}

/** Freie Zeiten zum Vorschlagen: die üblichen, aber ohne Vorlauf, Limits und Buchungszeitraum. null = nicht erlaubt */
export const suggestedTimes = (et: LoadedEventType, allowed: string[], hostId?: string) => {
  const team = forHosts(et, allowed, hostId);
  return team && withoutCustomerRules(team);
};

/** Steht in der Adresse statt eines bestimmten Gastgebers */
export const ANYONE = "alle";

type Moved = Parameters<typeof loadEventTypeOf>[0] & { organizationId: string; coHostIds: string[] };

async function signedInAt(orgSlug: string) {
  const userId = (await auth())?.user?.id;
  return userId ? db.membership.findFirst({ where: { userId, organization: { slug: orgSlug } } }) : null;
}

/** Wessen Zeiten das Team beim Eintragen oder Verschieben sieht. null = nicht angemeldet, nicht erlaubt oder nicht da */
export async function teamTimes(orgSlug: string, eventSlug: string, team: string, moved: Moved | null) {
  const membership = await signedInAt(orgSlug);
  if (!membership) return null;
  const { organizationId, role } = membership;
  if (moved) {
    const et = moved.organizationId === organizationId && mayEdit(moved, membership.userId, role) ? await loadEventTypeOf(moved, { forTeam: true }) : null;
    return et && withoutCustomerRules(et);
  }
  const et = await loadEventTypeForTeam(organizationId, eventSlug);
  return et && suggestedTimes(et, hostsFor(et, membership.userId, role), team === ANYONE ? undefined : team);
}

/** Zeiten, auf die ein ganzer Gruppentermin verschoben werden kann. null = nicht angemeldet, nicht erlaubt oder nicht da */
export async function groupTimes(orgSlug: string, groupId: string) {
  const membership = await signedInAt(orgSlug);
  const found = membership && (await findAppointment(membership.organizationId, groupId));
  if (!found?.whole || !mayEdit(found.booking, membership!.userId, membership!.role)) return null;
  const et = await typeForGroup(found.booking);
  return et && { et: withoutCustomerRules(et), moved: movedGroup(found.booking) };
}

/** Wer am Telefon ist: Angaben aus einem früheren Termin, damit niemand sie noch einmal eintippen muss */
export const findContact = (access: Access, attendeeId: string) =>
  db.attendee.findFirst({
    where: { id: attendeeId, booking: visibleBookings(access) },
    select: { name: true, email: true, company: true, phone: true, timeZone: true, booking: { select: { language: true, eventType: { select: { slug: true } } } } },
  });

const text = (form: FormData, name: string, max: number) => String(form.get(name) ?? "").trim().slice(0, max);

function parseStart(value: unknown) {
  const start = instantSchema.safeParse(value);
  if (!start.success) throw new UserError("Wähle zuerst eine Zeit aus.", "First choose a time.");
  const at = start.data.getTime();
  if (at <= Date.now()) throw new UserError("Diese Zeit ist schon vorbei.", "This time has already passed.");
  if (at > Date.now() + MAX_PERIOD_DAYS * DAY) throw new UserError("Der Termin darf höchstens zwei Jahre in der Zukunft liegen.", "The appointment can be at most two years in the future.");
  if (at % STEP) throw new UserError("Wähle eine Uhrzeit in Schritten von fünf Minuten, zum Beispiel 10:05 Uhr.", "Choose a time in steps of five minutes, for example 10:05.");
  return start.data;
}

/** Eine Serie schickt das Feld mehrmals, für jeden Termin einmal. */
function parseStarts(form: FormData): Date[] {
  const values = form.getAll("start");
  if (values.length > MAX_SERIES) throw new UserError(`Auf einmal lassen sich höchstens ${MAX_SERIES} Termine eintragen.`, `At most ${MAX_SERIES} appointments can be added at once.`);
  const starts = new Set((values.length ? values : [null]).map((value) => parseStart(value).getTime()));
  return [...starts].sort((a, b) => a - b).map((start) => new Date(start));
}

function parsePerson(form: FormData) {
  const name = nameSchema.safeParse(text(form, "name", 200));
  if (!name.success) throw new UserError(text(form, "name", 200) ? both(errorTexts("DE").nameWithLink, errorTexts("EN").nameWithLink) : both("Gib an, für wen der Termin ist.", "Enter who the appointment is for."));
  const company = companySchema.safeParse(text(form, "company", 200));
  if (!company.success) throw new UserError("Der Name der Firma darf höchstens 120 Zeichen lang sein.", "The company name can be at most 120 characters long.");
  const [address, phone] = [text(form, "email", 300), text(form, "phone", 40)];
  const email = address ? emailSchema.safeParse(address) : null;
  if (email && !email.success) throw new UserError("Diese E-Mail-Adresse ist nicht vollständig. Ohne Adresse lass das Feld leer.", "This email address is not complete. If there is no address, leave the field empty.");
  if (phone && !isPhone(phone)) throw new UserError(`Telefon: ${errorTexts("DE").phoneIncomplete}`, `Phone: ${errorTexts("EN").phoneIncomplete}`);
  return { name: name.data, email: email?.data ?? null, company: company.data, phone: phone.replace(/\s+/g, " ") || null };
}

/** Was am Telefon gesagt wurde. Fragen dürfen offen bleiben, und ein leeres Kästchen heißt nur, dass niemand gefragt hat. */
function parseAnswers(et: LoadedEventType, form: FormData) {
  const input = answersSchema.safeParse(answersFrom(form, askedQuestions(et.intake)));
  if (!input.success) throw new UserError("Bitte prüfe die Antworten auf die Fragen.", "Please check the answers to the questions.");
  const questions = askedQuestions(et.intake)
    .filter((q) => q.kind !== "checkbox" || input.data[q.id])
    .map((q) => ({ ...q, required: false }));
  const intake = { ...parseIntake(et.intake), questions };
  const { answers, participants } = collectAnswers(intake, input.data);
  const stored = storedAnswers(intake, answers, participants);
  return { answers: stored.length ? stored : undefined, participants };
}

/**
 * Trägt einen Termin aus dem Formular ein, bei einer Serie alle auf einmal. Wer eine Adresse hat, bekommt eine Bestätigung.
 * Liefert den ersten und die Zeiten einer Serie, für die es nicht geklappt hat.
 */
export async function enterBooking(form: FormData, who: { organizationId: string; role: string; timeZone: string; by: Actor & { userId: string }; access: Access }) {
  const { organizationId, role, by } = who;
  const found = await loadEventTypeForTeam(organizationId, text(form, "typ", 80));
  if (!found) throw new UserError("Diesen Meeting-Typ gibt es nicht mehr.", "This meeting type no longer exists.");
  const hostId = text(form, "bei", 40) || undefined;
  const team = forHosts(found, hostsFor(found, by.userId, role), hostId);
  if (!team) throw new UserError("Für diese Person darfst du keine Termine eintragen.", "You are not allowed to add appointments for this person.");
  const et = withDuration(team, Number(form.get("duration")));
  if (!et) throw new UserError("Diese Dauer gibt es nicht mehr. Lade die Seite bitte neu.", "This duration no longer exists. Please reload the page.");
  const person = parsePerson(form);
  const starts = parseStarts(form);
  if (starts.length > 1 && et.mode === "ROUND_ROBIN" && et.hosts.length > 1) throw new UserError("Für eine Serie wähle zuerst aus, bei wem sie stattfindet.", "For a series, first choose who it is with.");
  const { answers, participants } = parseAnswers(et, form);
  const contact = text(form, "kunde", 40) ? await findContact(who.access, text(form, "kunde", 40)) : null;
  const enter = (start: Date, seriesId?: string) =>
    createBooking(
      // Reihum zählt die ganze Mannschaft, auch wenn nur eine Person gefragt ist
      atAnyTime({ ...et, hosts: found.hosts }),
      {
        ...person,
        start,
        // In dieser Zeitzone stehen die Zeiten in seinen Mails
        timeZone: contact?.timeZone ?? who.timeZone,
        guests: participants,
        notes: text(form, "notes", 2000) || undefined,
        language: languageFor(et, form.get("language")),
      },
      { approved: true, enteredBy: by, onlyHosts: et.sessionsOf, answers, maxGuests: participants.length, seriesId },
    );
  const [first] = starts;
  const entered = await explained(et, first, by.userId, async () => (starts.length > 1 ? enterSeries(et.organizationId, starts, by, enter) : { booking: await enter(first), missing: [] }));
  const { booking, missing } = entered;
  const count = starts.length - missing.length;
  await noteBooking(booking, by, both(`hat ${count > 1 ? `eine Serie mit ${count} Terminen ab dem` : booking.groupId ? "einen Teilnehmer für den" : "einen Termin am"} ${at(booking.startTime)} eingetragen`, `added ${count > 1 ? `a series of ${count} appointments from` : booking.groupId ? "a participant for" : "an appointment on"} ${at(booking.startTime)}`));
  return entered;
}

/** Mit fester Sprache am Meeting-Typ oder in der Organisation gibt es nichts zu wählen. */
export const asksLanguage = (et: { language: Language | null; organization: { language: Language | null } }) => !et.language && !et.organization.language;
const languageFor = (et: LoadedEventType, chosen: unknown) => (asksLanguage(et) && readLanguage(String(chosen ?? ""))) || chooseLanguage({ eventType: et, org: et.organization });

/** Verschiebt einen Termin auf eine beliebige freie Zeit. `whole`: den ganzen Gruppentermin, sonst nur diese eine Buchung */
export async function moveBooking({ booking, whole }: { booking: BookingDetails; whole: boolean }, startText: unknown, by: Actor & { userId: string }) {
  const start = parseStart(startText);
  const et = await (whole ? typeForGroup(booking) : loadEventTypeOf(booking, { forTeam: true }));
  if (booking.status !== "CONFIRMED" || !et) throw new UserError("Dieser Termin lässt sich nicht mehr verschieben.", "This appointment can no longer be rescheduled.");
  const move = whole ? () => moveGroup(booking, start, by).then(() => booking) : () => rescheduleBooking(booking.manageToken, start, { by, anyTime: true });
  return explained(et, start, by.userId, move);
}

/** Sagt genauer als „nicht mehr frei“, woran es liegt. */
async function explained<T>(et: LoadedEventType, start: Date, ownId: string, change: () => Promise<T>): Promise<T> {
  try {
    return await change();
  } catch (err) {
    const { taken, justTaken } = errorTexts("DE");
    if (!(err instanceof CustomerError) || ![taken, justTaken].includes(err.message)) throw err;
    throw new UserError(await whyNotFree(et, start, ownId));
  }
}

async function whyNotFree(et: LoadedEventType, start: Date, ownId: string) {
  const { mode, hosts: all, durationMin, seats, sessionsOf } = et;
  const sessions = isGroup(et) ? await sessionsBetween(et.id, start, new Date(start.getTime() + 1)) : [];
  if (sessions.some((s) => !sessionsOf || sessionsOf.includes(s.hostId))) return both(`Zu dieser Zeit sind alle ${seats} Plätze belegt. Wähle eine andere.`, `All ${seats} places are taken at this time. Choose another one.`);
  const hosts = mode === "SINGLE" ? all.slice(0, 1) : all;
  const end = new Date(start.getTime() + durationMin * 60_000);
  const readable = await Promise.all(hosts.map((h) => getBusy(h.userId, start, end).then(() => true, () => false)));
  const namesOf = (people: typeof hosts, you: string, someone: string, and: string) => people.map(({ user }) => (user.id === ownId ? you : (user.name ?? user.email ?? someone))).join(and);
  const nameOf = ({ user }: (typeof hosts)[number]) => user.name ?? user.email ?? "–";
  const unreadable = hosts.filter((_, i) => !readable[i]);
  // Beim Reihum-Prinzip genügt eine Person mit lesbarem Kalender
  const enough = mode === "ROUND_ROBIN" ? unreadable.length < hosts.length : !unreadable.length;
  if (!enough) {
    const calendar = unreadable.length === 1 && unreadable[0].userId === ownId ? both("Dein Kalender", "Your calendar") : both(`Der Kalender von ${namesOf(unreadable, "dir", "einem Gastgeber", " und ")}`, `The calendar of ${namesOf(unreadable, "you", "a host", " and ")}`);
    return both(`${calendar.de} ist nicht verbunden oder antwortet gerade nicht. Ohne ihn lässt sich nicht prüfen, ob die Zeit frei ist.`, `${calendar.en} is not connected or is not responding at the moment. Without it, it is not possible to check whether the time is free.`);
  }
  if (hosts.length > 1) return mode === "ROUND_ROBIN" ? both("Zu dieser Zeit hat niemand Zeit. Wähle eine andere.", "No one is free at this time. Choose another one.") : both("Zu dieser Zeit haben nicht alle Gastgeber Zeit. Wähle eine andere.", "Not all hosts are free at this time. Choose another one.");
  return hosts[0].userId === ownId ? both("Du hast zu dieser Zeit schon etwas vor. Wähle eine andere.", "You already have something else at this time. Choose another one.") : both(`${nameOf(hosts[0])} hat zu dieser Zeit schon etwas vor. Wähle eine andere.`, `${nameOf(hosts[0])} already has something else at this time. Choose another one.`);
}
