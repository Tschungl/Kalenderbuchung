import type { Interval } from "@/lib/availability";

/**
 * Ein Termin, der beim Verschieben nicht im Weg stehen soll: er wird ja frei, sobald der neue steht.
 * `eventId` gilt im Kalender des Gastgebers, `uid` (iCalUID) in allen Kalendern der Teilnehmer.
 */
export type IgnoredEvent = Interval & { eventId: string | null; uid: string | null };

export function isIgnored(ignore: IgnoredEvent, eventId?: string | null, uid?: string | null) {
  return (!!eventId && eventId === ignore.eventId) || (!!uid && uid === ignore.uid);
}

/** Nimmt einen Zeitraum aus belegten Zeiten heraus. */
export function cutOut(busy: Interval[], hole: Interval): Interval[] {
  return busy.flatMap((b) => {
    if (b.end <= hole.start || b.start >= hole.end) return [b];
    const rest: Interval[] = [];
    if (b.start < hole.start) rest.push({ start: b.start, end: hole.start });
    if (b.end > hole.end) rest.push({ start: hole.end, end: b.end });
    return rest;
  });
}
