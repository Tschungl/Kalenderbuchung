import { slugify } from "@/lib/slug";

/**
 * Adressen von Buchungsseiten ändern sich, verschickte Links nicht. Eine frühere Adresse führt deshalb weiter zur selben
 * Seite, und kleine Fehler im Link schaden nicht: „/Kanzlei-Sommer/Erstgespräch.“ meint „/kanzlei-sommer/erstgespraech“.
 */

/** So viele frühere Adressen gelten weiter */
const KEPT = 20;

/** Neue Adresse für `update`. Die bisherige kommt zu den früheren. */
export const renamed = (current: { slug: string; oldSlugs: string[] }, slug: string) => ({
  slug,
  oldSlugs: [...new Set([...current.oldSlugs, current.slug])].filter((old) => old !== slug).slice(-KEPT),
});

/** Welche Adresse dürfte gemeint sein? Leer, wenn keine: Nach Dateien wie „logo.png“ fragen nur Browser und Suchmaschinen. */
export function meantSlug(given: string): string {
  let text = given;
  try {
    text = decodeURIComponent(given);
  } catch {
    // Kaputte Zeichen fallen gleich weg
  }
  return /\.\w/.test(text) ? "" : slugify(text, "");
}

/** Bedingung für die Datenbank: heißt so oder hieß einmal so */
export const knownAs = (slug: string) => ({ OR: [{ slug }, { oldSlugs: { has: slug } }] });
