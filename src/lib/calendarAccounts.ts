import type { Account, Prisma } from "@prisma/client";

/** Welche verbundenen Konten einer Person als Kalender zählen. Reine Auswahl, ohne Zugriff auf Google oder Outlook. */
export const MS_PROVIDER = "microsoft-entra-id";
export type CalendarProvider = "google" | "microsoft";

export const PROVIDER_LABEL: Record<CalendarProvider, string> = { google: "Google Kalender", microsoft: "Outlook / Microsoft 365" };

/**
 * Demo-Modus (DEMO_CALENDAR=1): kein echter Kalender nötig, es gibt feste belegte Zeiten (siehe src/lib/calendar.ts).
 * Nur für Vorführungen und Tests.
 */
export const demoCalendar = () => process.env.DEMO_CALENDAR === "1";

/** Steht bei jedem Konto für den Hauptkalender, egal wie Google oder Outlook ihn nennt */
export const PRIMARY = "primary";

export const providerOf = (account: { provider: string }): CalendarProvider => (account.provider === MS_PROVIDER ? "microsoft" : "google");

export type Target = { targetAccountId: string | null; targetCalendarId: string };

type Selected = Pick<Account, "provider" | "providerAccountId" | "createdAt" | "busyCalendars">;

/** Zuerst verbundene Konten zuerst, damit ein weiteres nie von selbst die neuen Termine bekommt */
export const byAge = <A extends Pick<Account, "createdAt" | "provider">>(accounts: A[]): A[] =>
  [...accounts].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.provider.localeCompare(b.provider));

/** Konto und Kalender für neue Termine: das gewählte, sonst der Hauptkalender des ersten Kontos, das als Kalender zählt */
export function targetOf<A extends Selected>({ targetAccountId, targetCalendarId }: Target, accounts: A[]): { account: A; calendarId: string } | null {
  const sorted = byAge(accounts);
  const chosen = sorted.find((a) => a.providerAccountId === targetAccountId);
  const account = chosen ?? sorted.find((a) => a.busyCalendars.length > 0) ?? sorted[0];
  return account ? { account, calendarId: chosen || !targetAccountId ? targetCalendarId : PRIMARY } : null;
}

/**
 * Konten mit den Kalendern, deren Termine als belegt zählen. Der Kalender für neue Termine gehört immer dazu:
 * Wer dort einen Termin von Hand verschiebt, soll zur neuen Zeit nicht noch einmal gebucht werden.
 */
export function countedCalendars<A extends Selected>(target: Target, accounts: A[]): { account: A; calendarIds: string[] }[] {
  const into = targetOf(target, accounts);
  return byAge(accounts)
    .map((account) => ({ account, calendarIds: [...new Set([...account.busyCalendars, ...(account === into?.account ? [into.calendarId] : [])])] }))
    .filter(({ calendarIds }) => calendarIds.length > 0);
}

/** Hat die Person beim Anmelden den Zugriff auf den Kalender erlaubt? Ohne Angabe (alte Konten) ist es unbekannt und gilt als Ja. */
export const mayReadCalendar = ({ scope }: Pick<Account, "scope">) => !scope || /calendar/i.test(scope);

/** Was connectionOf braucht, ohne die Zugangsdaten mitzuladen */
export const CONNECTION = {
  targetAccountId: true,
  targetCalendarId: true,
  accounts: { select: { provider: true, providerAccountId: true, createdAt: true, busyCalendars: true, scope: true, problem: true } },
} satisfies Prisma.UserSelect;

type ConnectedUser = Prisma.UserGetPayload<{ select: typeof CONNECTION }>;

/**
 * Stand der Kalender-Verbindung einer Person. Nur bei „ok“ gibt es freie Zeiten:
 * - missing: kein Kalender verbunden oder der Zugriff wurde beim Anmelden nicht erlaubt
 * - broken:  ein Kalender ist nicht mehr lesbar (siehe src/lib/calendarProblems.ts)
 */
export function connectionOf(user: ConnectedUser): { state: "ok" | "missing" | "broken"; providers: CalendarProvider[] } {
  const accounts = countedCalendars(user, user.accounts).map((c) => c.account);
  const providers = [...new Set(accounts.map(providerOf))];
  if (demoCalendar()) return { state: "ok", providers: providers.length ? providers : ["google"] };
  if (!accounts.length || !accounts.every(mayReadCalendar)) return { state: "missing", providers };
  return { state: accounts.some((a) => a.problem) ? "broken" : "ok", providers };
}
