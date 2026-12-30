import { addDays, formatDay, isDay } from "@/lib/calendarGrid";
import { dateFormat } from "@/lib/format";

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

/** „am Montag, 4. Januar“, „vom 4. bis 8. Januar“, „vom 28. Dezember 2026 bis 5. Januar 2027“ */
export function periodText({ from, to }: Days): string {
  if (from === to) return `am ${formatDay(from)}`;
  const text = (day: string, options: Intl.DateTimeFormatOptions) => dateFormat("de-DE", { ...options, timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
  const [sameYear, sameMonth] = [from.slice(0, 4) === to.slice(0, 4), from.slice(0, 7) === to.slice(0, 7)];
  const full: Intl.DateTimeFormatOptions = { day: "numeric", month: "long", year: sameYear ? undefined : "numeric" };
  return `vom ${sameMonth ? `${Number(from.slice(8))}.` : text(from, full)} bis ${text(to, full)}`;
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
  note: string;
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
export function summary(handed: number, cancelled: number): string {
  if (handed && cancelled) return `${handed} übergeben und ${cancelled} absagen`;
  const count = handed || cancelled;
  return `${count === 1 ? "Einen Termin" : `${count} Termine`} ${handed ? "übergeben" : "absagen"}`;
}

export type Outcome = { blocked: boolean; handed: number; cancelled: number; failed: string[] };
/** So viele Gründe stehen in der Meldung, der Rest ist an den Terminen selbst zu sehen */
const REASONS = 4;

/** Was passiert ist, als Meldung am Formular */
export function report({ blocked, handed, cancelled, failed }: Outcome): string {
  const count = (n: number) => (n === 1 ? "Ein Termin ist" : `${n} Termine sind`);
  const done = [blocked && "Neue Buchungen sind gesperrt.", handed && `${count(handed)} übergeben.`, cancelled && `${count(cancelled)} abgesagt.`].filter(Boolean).join(" ");
  if (!failed.length) return done;
  const more = failed.length - REASONS;
  return [done, ...failed.slice(0, REASONS), more > 0 && `Bei ${more === 1 ? "einem weiteren Termin" : `${more} weiteren Terminen`} hat es auch nicht geklappt.`].filter(Boolean).join("\n");
}
