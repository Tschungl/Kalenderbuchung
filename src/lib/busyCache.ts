import type { Interval } from "@/lib/availability";
import { getBusy, type CalendarProvider } from "@/lib/calendar";

/**
 * Kurzzeit-Zwischenspeicher für Belegt-Zeiten aus Google/Outlook, nur für die Anzeige
 * freier Zeiten. Vor dem Buchen wird der Kalender immer frisch abgefragt (siehe booking.ts).
 *
 * - jünger als FRESH_MS: direkt verwenden
 * - jünger als STALE_MS: direkt verwenden und im Hintergrund erneuern
 * - gleichzeitige Anfragen teilen sich eine Kalender-Abfrage
 */
const FRESH_MS = 30_000;
const STALE_MS = 180_000;
const MAX_ENTRIES = 2000;
const DAY = 86_400_000;

type Entry = { loadedAt: number; value: Promise<Interval[]>; refreshing?: boolean };
const entries = new Map<string, Entry>();
/** Zählt Änderungen pro Gastgeber, damit ältere laufende Abfragen nichts Veraltetes ablegen */
const versions = new Map<string, number>();
const version = (userId: string) => versions.get(userId) ?? 0;

function store(key: string, entry: Entry) {
  entries.delete(key);
  entries.set(key, entry);
  if (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value!);
}

export async function getBusyCached(userId: string, from: Date, to: Date, provider?: CalendarProvider): Promise<Interval[]> {
  // Auf ganze Tage runden, damit Besucher mit leicht anderem Zeitraum denselben Eintrag treffen.
  // Der Tag davor und danach gehört dazu, weil Pufferzeiten über den Zeitraum hinausreichen.
  const start = new Date((Math.floor(from.getTime() / DAY) - 1) * DAY);
  const end = new Date((Math.ceil(to.getTime() / DAY) + 1) * DAY);
  const key = `${userId}|${start.getTime()}|${end.getTime()}`;
  const load = () => getBusy(userId, start, end, provider);

  const hit = entries.get(key);
  const age = hit ? Date.now() - hit.loadedAt : Infinity;
  if (hit && age < STALE_MS) {
    if (age >= FRESH_MS && !hit.refreshing) {
      hit.refreshing = true;
      const before = version(userId);
      load().then(
        (value) => {
          if (version(userId) === before) store(key, { loadedAt: Date.now(), value: Promise.resolve(value) });
        },
        (err) => {
          hit.refreshing = false;
          console.error(`[kalender] Aktualisierung für ${userId} fehlgeschlagen`, err);
        },
      );
    }
    return hit.value;
  }

  const entry: Entry = { loadedAt: Date.now(), value: load() };
  store(key, entry);
  // Fehler nicht zwischenspeichern
  entry.value.catch(() => {
    if (entries.get(key) === entry) entries.delete(key);
  });
  return entry.value;
}

/** Nach Buchung oder Absage: Belegt-Zeiten dieses Gastgebers neu laden. */
export function forgetBusy(userId: string) {
  versions.set(userId, version(userId) + 1);
  for (const key of entries.keys()) if (key.startsWith(`${userId}|`)) entries.delete(key);
}
