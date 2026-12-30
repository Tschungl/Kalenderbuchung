/** Plätze bei Gruppenterminen. Reine Funktionen, auch für Formulare im Browser. Das Übrige steht in src/lib/group.ts. */
import type { T } from "@/lib/texts/team";

/** So viele Plätze hat ein Termin höchstens */
export const MAX_SEATS = 500;

export const isGroup = (et: { seats: number }) => et.seats > 1;

/** Jede Person belegt einen Platz, auch mitgebrachte Gäste. Von gelöschten Kunden ist nur noch die Buchung da. */
export const seatsOf = (booking: { attendees: unknown[] }) => Math.max(1, booking.attendees.length);

/** Wurde die Gruppe später verkleinert, können mehr Plätze belegt sein, als es gibt */
export const seatsLeft = (seats: number, taken: number) => Math.max(0, seats - taken);

/** Stand der Plätze, z.B. „3 von 10“ */
export const seatsText = (seats: number, taken: number, t: T) => t(`${taken} von ${Math.max(seats, taken)}`, `${taken} of ${Math.max(seats, taken)}`);
