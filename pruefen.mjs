#!/usr/bin/env node
/**
 * Prüft die laufende App: Datenbank, Adresse, Anmeldung, Mailversand, KI-Assistent und mehr.
 *
 *   docker compose exec app node pruefen.mjs                      alles prüfen
 *   docker compose exec app node pruefen.mjs --mail ich@firma.de  dabei auch eine Test-Mail verschicken
 *
 * Endet mit Status 1, wenn etwas fehlt oder nicht funktioniert. Die Prüfungen selbst stehen in src/lib/setupCheck.ts.
 */
import { createHmac } from "node:crypto";
import { parseArgs, styleText } from "node:util";

const MARKS = { ok: ["✓", "green"], hint: ["!", "yellow"], error: ["✗", "red"], off: ["–", "gray"] };

function stop(message) {
  console.error(message);
  process.exit(1);
}

let mail;
try {
  ({ mail } = parseArgs({ options: { mail: { type: "string" } } }).values);
} catch {
  stop("Aufruf: node pruefen.mjs [--mail ich@firma.de]");
}

const { AUTH_SECRET, PORT = "3000" } = process.env;
if (!AUTH_SECRET) stop("AUTH_SECRET fehlt in .env. Erzeugen mit: openssl rand -base64 32");

const token = createHmac("sha256", AUTH_SECRET).update("einrichtung").digest("hex");
// Unter diesem Namen antwortet die App, egal ob sie auf 127.0.0.1 oder auf ::1 hört
const answer = await fetch(`http://localhost:${PORT}/api/setup`, {
  method: "POST",
  headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
  body: JSON.stringify({ mail }),
}).catch(() => stop(`Die App antwortet nicht auf Port ${PORT}. Läuft sie? Den Grund zeigt: docker compose logs app`));
const { checks, error } = await answer.json().catch(() => ({}));
if (!checks) stop(error ?? `Die App antwortet mit Status ${answer.status}.`);

const width = Math.max(...checks.map((c) => c.name.length)) + 2;
/** Bricht lange Hinweise um und rückt sie unter die erste Zeile ein */
function wrap(text) {
  const room = Math.max(40, Math.min(process.stdout.columns ?? 100, 110) - width - 4);
  const lines = [""];
  for (const word of text.split(" ")) {
    if (lines.at(-1) && `${lines.at(-1)} ${word}`.length > room) lines.push(word);
    else lines[lines.length - 1] = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
  }
  return lines.join(`\n${" ".repeat(width + 4)}`);
}

console.log();
for (const { name, state, text } of checks) {
  const [mark, color] = MARKS[state];
  console.log(`  ${styleText(color, mark)} ${name.padEnd(width)}${wrap(text)}`);
}
const count = (state) => checks.filter((c) => c.state === state).length;
const [errors, hints] = [count("error"), count("hint")];
const later = hints ? ` ${hints === 1 ? "Ein Hinweis steht" : `${hints} Hinweise stehen`} noch oben.` : "";
console.log(errors ? `\n${errors === 1 ? "Ein Punkt ist" : `${errors} Punkte sind`} noch offen.${later}\n` : `\nAlles bereit.${later}\n`);
process.exitCode = errors ? 1 : 0;
