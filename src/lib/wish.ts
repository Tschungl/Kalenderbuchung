import { choosesHost, hostKey, takesTurns, type LoadedEventType } from "@/lib/slots";
import { slugify } from "@/lib/slug";
import { CustomerError } from "@/lib/texts/errors";

/**
 * Bei wem der Termin sein soll, wenn der Kunde sich eine Person aus dem Team ausgesucht hat. Ohne Wunsch kommt reihum
 * jemand dran, der Zeit hat. Der Wunsch bleibt an der Buchung stehen (`Booking.hostWished`), auch wenn sie umzieht.
 */
export type Wish = { onlyHosts?: string[]; hostWished?: true };

const at = (userId: string): Wish => ({ onlyHosts: [userId], hostWished: true });

/** Auswahl auf der Buchungsseite, siehe `hostKey`. Leer = egal */
export function readWish(et: LoadedEventType, key?: string): Wish {
  if (!key) return {};
  const host = choosesHost(et) ? et.hosts.find((h) => hostKey(h) === key) : undefined;
  if (!host) throw new CustomerError((tx) => tx.hostGone, 409);
  return at(host.userId);
}

/** Bestimmte Person über ihr Konto, z.B. für die REST-API. Ohne Wunsch, wenn sie nicht (mehr) dabei ist */
export const wishFor = (et: LoadedEventType, userId?: string | null): Wish => (userId && takesTurns(et) && et.hosts.some((h) => h.userId === userId) ? at(userId) : {});

/** Beim Verschieben bleibt es bei der Person, die sich der Kunde ausgesucht hat, außer er wählt neu. `key` siehe `readWish` */
export const wishAfterMove = (et: LoadedEventType, old: { hostId: string; hostWished: boolean }, key?: string): Wish =>
  key !== undefined && choosesHost(et) ? readWish(et, key) : wishFor(et, old.hostWished ? old.hostId : null);

export type HostOption = { id: string; name: string };

/** Wer auf der Buchungsseite zur Wahl steht. Ohne Namen lässt sich niemand aussuchen. */
export const hostOptions = (et: LoadedEventType): HostOption[] => (choosesHost(et) ? et.hosts.flatMap((h) => (h.user.name ? [{ id: hostKey(h), name: h.user.name }] : [])) : []);

const short = (name: string) => slugify(name, "");

/** Person aus der Adresse einer Buchungsseite, z.B. ?host=anna-sommer. Heißen zwei so, wählt der Kunde selbst. */
export function hostFrom(options: HostOption[], text?: string) {
  const named = text ? options.filter(({ id, name }) => id === text || (short(text) && short(name) === short(text))) : [];
  return named.length === 1 ? named[0].id : undefined;
}

/** Was in einem persönlichen Link steht: der Name, oder die Kennung, wenn er nicht eindeutig ist */
export const hostParam = (options: HostOption[], { id, name }: HostOption) => (hostFrom(options, short(name)) === id ? short(name) : id);
