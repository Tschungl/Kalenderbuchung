import { db } from "@/lib/db";
import { forgetBusy } from "@/lib/busyCache";
import { calendarOverview, getBusy } from "@/lib/calendar";
import { MS_PROVIDER, PRIMARY, mayReadCalendar, mayWriteCalendar, targetOf } from "@/lib/calendarAccounts";
import { CalendarProblem } from "@/lib/calendarProblems";
import { UserError } from "@/lib/formAction";
import { revokeGoogleAccess } from "@/lib/google";
import { encryptSecret } from "@/lib/security/crypto";

/** Was sich an den verbundenen Konten ändert: anmelden, weiteres Konto verbinden, Kalender auswählen, trennen. */

/** Google beantwortet höchstens 50 Kalender auf einmal */
const MAX_CALENDARS = 40;
const DAY = 86_400_000;

type Login = {
  provider: string;
  providerAccountId: string;
  access_token?: string | null;
  refresh_token?: string | null;
  expires_at?: number | null;
  scope?: string | null;
};

const keyOf = ({ provider, providerAccountId }: Login) => ({ provider_providerAccountId: { provider, providerAccountId } });

/** Jede Anmeldung bringt neue Zugangsdaten. Danach gilt eine Störung als behoben, bis die nächste Abfrage etwas anderes zeigt. */
export async function rememberLogin(login: Login, email?: string | null) {
  if (login.provider !== "google" && login.provider !== MS_PROVIDER) return;
  const before = await db.account.findUnique({ where: keyOf(login), select: { userId: true, scope: true, busyCalendars: true } });
  if (!before) return;
  // War das Konto nur zum Anmelden da und darf jetzt der Kalender gelesen werden, soll er auch zählen
  const newlyAllowed = !before.busyCalendars.length && !mayReadCalendar(before) && mayReadCalendar({ scope: login.scope ?? null });
  await db.account.update({
    where: keyOf(login),
    data: {
      email: email ?? undefined,
      ...(login.refresh_token && {
        access_token: encryptSecret(login.access_token),
        refresh_token: encryptSecret(login.refresh_token),
        expires_at: login.expires_at,
        scope: login.scope,
        problem: null,
        problemSince: null,
      }),
      ...(newlyAllowed && { busyCalendars: [PRIMARY] }),
    },
  });
  forgetBusy(before.userId);
}

/**
 * Ein weiteres Konto kommt dazu. Neue Termine gehen weiter dorthin, wo sie bisher hinkamen, außer die App darf dort nichts
 * eintragen. Durfte sie bei den bisherigen Konten keinen Kalender lesen, waren sie nur zum Anmelden da, und das neue übernimmt.
 */
export async function addAccount(userId: string, providerAccountId: string) {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, include: { accounts: true } });
  const added = user.accounts.find((a) => a.providerAccountId === providerAccountId);
  const others = user.accounts.filter((a) => a !== added);
  if (!added || !others.length) return;
  const loginOnly = { data: { busyCalendars: [] as string[] } };
  if (!mayReadCalendar(added)) {
    // Ohne Erlaubnis würde das Konto alle freien Zeiten sperren
    await db.account.update({ where: keyOf(added), ...loginOnly });
  } else if (others.some(mayReadCalendar)) {
    const before = targetOf(user, others)!;
    const target = mayWriteCalendar(before.account) || !mayWriteCalendar(added) ? before : { account: added, calendarId: PRIMARY };
    await db.user.update({ where: { id: userId }, data: { targetAccountId: target.account.providerAccountId, targetCalendarId: target.calendarId } });
  } else {
    await db.$transaction([
      db.account.updateMany({ where: { userId, providerAccountId: { not: added.providerAccountId } }, ...loginOnly }),
      db.user.update({ where: { id: userId }, data: { targetAccountId: added.providerAccountId, targetCalendarId: PRIMARY } }),
    ]);
  }
  forgetBusy(userId);
}

export type CalendarChoice = { busy: Record<string, string[]>; target: { accountId: string; calendarId: string } };

/** Speichert, welche Kalender als belegt zählen und wohin neue Termine kommen. Prüft die Auswahl direkt bei Google und Outlook. */
export async function saveCalendarChoice(userId: string, choice: CalendarChoice) {
  const { accounts, target: before } = await calendarOverview(userId);
  const { accountId, calendarId } = choice.target;
  const into = accounts.find((a) => a.id === accountId);
  const unchanged = before?.accountId === accountId && before.calendarId === calendarId;
  if (!into || !(unchanged || into.calendars?.some((c) => c.id === calendarId && c.writable))) {
    throw new UserError("In diesen Kalender lassen sich keine Termine eintragen. Bitte wähle einen anderen.", "Appointments can’t be added to this calendar. Please choose another one.");
  }
  const updates = accounts.flatMap((account) => {
    // Lässt sich die Liste gerade nicht laden, bleibt die Auswahl dieses Kontos, wie sie ist
    if (!account.calendars) return [];
    const known = new Set(account.calendars.map((c) => c.id));
    const busy = [...new Set(choice.busy[account.id] ?? [])].filter((id) => known.has(id));
    if (busy.length > MAX_CALENDARS) throw new UserError(`Es können höchstens ${MAX_CALENDARS} Kalender pro Konto zählen.`, `At most ${MAX_CALENDARS} calendars per account can count.`);
    return db.account.updateMany({ where: { userId, providerAccountId: account.id }, data: { busyCalendars: busy } });
  });
  await db.$transaction([
    ...updates,
    db.user.update({ where: { id: userId }, data: { targetAccountId: accountId, targetCalendarId: calendarId } }),
    // Im neuen Kalender darf die App etwas eintragen, das wurde oben geprüft
    ...(unchanged ? [] : [db.account.updateMany({ where: { userId, problem: "write" }, data: { problem: null, problemSince: null } })]),
  ]);
  await recheck(userId);
}

/** Fragt den Kalender einmal ab, damit eine Störung gleich nach einer Änderung auffällt oder verschwindet. */
async function recheck(userId: string) {
  forgetBusy(userId);
  await db.account.updateMany({ where: { userId, busyCalendars: { isEmpty: true } }, data: { problem: null, problemSince: null } });
  await getBusy(userId, new Date(), new Date(Date.now() + DAY)).catch((err) => {
    if (!(err instanceof CalendarProblem)) console.error(`[kalender] Prüfung für ${userId} fehlgeschlagen`, err);
  });
}

/** Trennt ein Konto. Das letzte bleibt, sonst käme die Person nicht mehr in ihren Zugang. */
export async function disconnectAccount(userId: string, providerAccountId: string) {
  const accounts = await db.account.findMany({ where: { userId } });
  const account = accounts.find((a) => a.providerAccountId === providerAccountId);
  if (!account) throw new UserError("Dieses Konto ist schon getrennt.", "This account has already been disconnected.");
  if (accounts.length === 1) throw new UserError("Mit diesem Konto meldest du dich an. Verbinde zuerst ein anderes.", "You sign in with this account. Connect another one first.");
  await db.$transaction([
    db.account.delete({ where: keyOf(account) }),
    db.user.updateMany({ where: { id: userId, targetAccountId: providerAccountId }, data: { targetAccountId: null, targetCalendarId: PRIMARY } }),
  ]);
  if (account.provider === "google") {
    await revokeGoogleAccess(account).catch((err) => console.error("[kalender] Zugriff bei Google nicht zurückgegeben", err));
  }
  await recheck(userId);
}
