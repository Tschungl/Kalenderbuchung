import { addDays, formatDay, isDay } from "@/lib/calendarGrid";
import { dateFormat } from "@/lib/format";
import { both, teamTexts, type Both, type T } from "@/lib/texts/team";

/** Reine Funktionen für Abwesenheiten, auch für den Browser. Alles mit Datenbank und Kalender steht in src/lib/absence.ts. */

/** Diese Wahl sagt dem Kunden ab, jede andere ist die Kennung der Person, die übernimmt. Leer = der Termin bleibt, wie er ist. */
export const CANCEL = "absagen";
/** Vor der Kennung des Termins im Formular */
export const FIELD = "termin-";

/** So viele Termine lassen sich auf einmal regeln, die übrigen kommen danach dran */
export const MAX_SETTLED = 50;
/** So lang ist eine Abwesenheit höchstens */
const MAX_DAYS = 366;

/** Erster und letzter Tag */
export type Days = { from: string; to: string };

/** „am Montag, 4. Januar“, „vom 4. bis 8. Januar“, „vom 28. Dezember 2026 bis 5. Januar 2027“, englisch „on Monday 4 January“, „from 4 to 8 January“ */
export const periodText = (days: Days): Both => both(periodIn(days, teamTexts("DE")), periodIn(days, teamTexts("EN")));

function periodIn({ from, to }: Days, t: T): string {
  if (from === to) return t(`am ${formatDay(from, t.locale)}`, `on ${formatDay(from, t.locale)}`);
  const text = (day: string, options: Intl.DateTimeFormatOptions) => dateFormat(t.locale, { ...options, timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
  const [sameYear, sameMonth] = [from.slice(0, 4) === to.slice(0, 4), from.slice(0, 7) === to.slice(0, 7)];
  const full: Intl.DateTimeFormatOptions = { day: "numeric", month: "long", year: sameYear ? undefined : "numeric" };
  const first = Number(from.slice(8));
  return t(`vom ${sameMonth ? `${first}.` : text(from, full)} bis ${text(to, full)}`, `from ${sameMonth ? first : text(from, full)} to ${text(to, full)}`);
}

/** Zeitraum aus der Adresse oder einem Formular. Vergangene Tage fallen weg. `null`: Damit lässt sich nichts anfangen. */
export function readDays(from: unknown, to: unknown, today: string): Days | null {
  if (!isDay(from) || !isDay(to) || to < from || to < today || to > addDays(today, MAX_DAYS)) return null;
  return { from: from < today ? today : from, to };
}

/** Seite, auf der sich alles zu dieser Abwesenheit regeln lässt */
export const absencePath = (person: string, days?: Days) => `/dashboard/abwesenheit?${new URLSearchParams({ person, ...(days && { von: days.from, bis: days.to }) })}`;

export type Option = {
  id: string;
  name: string;
  able: boolean;
  note: Both;
  /** Hat während der eigenen Arbeitszeit nichts anderes vor */
  free: boolean;
  /** Nimmt solche Termine ohnehin an */
  usual: boolean;
};

type Open = { key: string; start: number; end: number; options: Option[] };

/**
 * Schlägt für jeden Termin vor, wer ihn übernimmt. Niemand bekommt zwei zur selben Zeit, und wer schon mehrere bekommen
 * hat, ist später dran. Findet sich niemand mit Zeit, fehlt der Termin im Ergebnis.
 */
export function propose(appointments: Open[]): Map<string, string> {
  const given = new Map<string, Open[]>();
  const plan = new Map<string, string>();
  const load = (o: Option) => given.get(o.id)?.length ?? 0;
  for (const appointment of [...appointments].sort((a, b) => a.start - b.start)) {
    const [best] = appointment.options
      .filter((o) => o.free && !given.get(o.id)?.some((g) => g.start < appointment.end && g.end > appointment.start))
      .sort((a, b) => Number(b.usual) - Number(a.usual) || load(a) - load(b));
    if (!best) continue;
    given.set(best.id, [...(given.get(best.id) ?? []), appointment]);
    plan.set(appointment.key, best.id);
  }
  return plan;
}

/** Was gleich passiert: „3 Termine übergeben“, „3 übergeben und 1 absagen“ */
export function summary(handed: number, cancelled: number, t: T): string {
  if (handed && cancelled) return t(`${handed} übergeben und ${cancelled} absagen`, `Hand over ${handed} and cancel ${cancelled}`);
  const count = handed || cancelled;
  return t(`${count === 1 ? "Einen Termin" : `${count} Termine`} ${handed ? "übergeben" : "absagen"}`, `${handed ? "Hand over" : "Cancel"} ${count === 1 ? "one appointment" : `${count} appointments`}`);
}

export type Outcome = { blocked: boolean; handed: number; cancelled: number; failed: Both[] };
/** So viele Gründe stehen in der Meldung, der Rest ist an den Terminen selbst zu sehen */
const REASONS = 4;

/** Was passiert ist, als Meldung am Formular */
export const report = (outcome: Outcome): Both => both(reportIn(outcome, teamTexts("DE")), reportIn(outcome, teamTexts("EN")));

function reportIn({ blocked, handed, cancelled, failed }: Outcome, t: T): string {
  const count = (n: number) => t(n === 1 ? "Ein Termin ist" : `${n} Termine sind`, n === 1 ? "One appointment has been" : `${n} appointments have been`);
  const done = [blocked && t("Neue Buchungen sind gesperrt.", "New bookings are blocked."), handed && `${count(handed)} ${t("übergeben", "handed over")}.`, cancelled && `${count(cancelled)} ${t("abgesagt", "cancelled")}.`].filter(Boolean).join(" ");
  if (!failed.length) return done;
  const more = failed.length - REASONS;
  return [done, ...failed.slice(0, REASONS).map((reason) => t(reason)), more > 0 && t(`Bei ${more === 1 ? "einem weiteren Termin" : `${more} weiteren Terminen`} hat es auch nicht geklappt.`, `${more === 1 ? "One more appointment" : `${more} more appointments`} also failed.`)].filter(Boolean).join("\n");
}
