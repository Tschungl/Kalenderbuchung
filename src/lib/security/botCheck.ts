import { createHmac, hkdfSync, randomBytes } from "node:crypto";
import { CustomerError } from "@/lib/texts/errors";
import { safeEqual } from "./crypto";
import { PARTS, bitsOf, fits, sha256 } from "./puzzle";

/**
 * Unsichtbare Bot-Prüfung vor Buchungen und KI-Gesprächen, ohne fremden Dienst: Der Server gibt eine Rechenaufgabe aus
 * (siehe puzzle.ts), der Browser löst sie, während der Kunde das Formular ausfüllt. Programme, die nur das Formular
 * abschicken, scheitern daran, und jede einzelne Buchung kostet Rechenzeit.
 *
 * Die Aufgabe ist unterschrieben, der Server muss sich ausgegebene also nicht merken, nur die benutzten. Das geschieht im
 * Speicher, wie beim Schutz vor Massenanfragen. Nach einem Neustart gälte eine benutzte Lösung bis zu ihrem Ablauf noch einmal.
 */

/** Zusammen rund 260.000 Prüfsummen: unter einer Sekunde am Computer, wenige Sekunden auf einem langsamen Handy */
const BITS = 15;
const VALID_MS = 30 * 60_000;
const MAX_USED = 50_000;

const used = new Map<string, { by: string; expires: number }>();

function sign(text: string) {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET fehlt: Die Bot-Prüfung kann keine Aufgaben unterschreiben");
  return createHmac("sha256", Buffer.from(hkdfSync("sha256", secret, "kalenderbuchung", "bot-pruefung", 32))).update(text).digest("base64url");
}

/** Neue Aufgabe. `bits` nur für Tests: Mit 0 passt jede Zahl. */
export function newTask({ bits = BITS, now = Date.now() } = {}) {
  const text = `${(now + VALID_MS).toString(36)}.${bits}.${randomBytes(12).toString("base64url")}`;
  return `${text}.${sign(text)}`;
}

const failed = () => new CustomerError((tx) => tx.botCheckFailed, 403);

/**
 * Prüft die Lösung und verbraucht sie. `by` ist der Fingerabdruck der Anfrage: Schickt der Browser genau dieselbe noch
 * einmal, weil die Antwort verloren ging, gilt auch die Lösung noch.
 */
export function checkSolution(solution: string | undefined, by: string, now = Date.now()) {
  const [task, values = ""] = (solution ?? "").split("~");
  const parts = task.split(".");
  if (parts.length !== 4 || !safeEqual(parts[3], sign(parts.slice(0, 3).join(".")))) throw failed();
  const expires = parseInt(parts[0], 36);
  if (expires < now) throw failed();
  const [seed, bits] = [sha256(task), bitsOf(task)];
  const numbers = values.split(".").map((v) => (/^[0-9a-z]{1,7}$/.test(v) ? parseInt(v, 36) : NaN));
  if (numbers.length !== PARTS || !numbers.every((value, part) => value < 2 ** 32 && fits(seed, part, value, bits))) throw failed();

  const before = used.get(task);
  if (before) {
    if (before.by !== by) throw failed();
    return;
  }
  if (used.size >= MAX_USED) for (const [key, entry] of used) if (entry.expires < now) used.delete(key);
  if (used.size >= MAX_USED) used.delete(used.keys().next().value!);
  used.set(task, { by, expires });
}

/** Fertige Lösung ohne Rechnen, nur für Tests: Sie brauchen dafür AUTH_SECRET */
export const freeSolution = () => `${newTask({ bits: 0 })}~${Array(PARTS).fill("0").join(".")}`;
