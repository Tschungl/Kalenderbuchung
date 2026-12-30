/** Telefonnummern: gespeichert wie eingetippt, damit sie jeder wiedererkennt */

const PHONE = /^\+?[\d\s()/.-]+$/;
export const isPhone = (s: string) => PHONE.test(s) && s.length <= 30 && s.replace(/\D/g, "").length >= 5;

/**
 * Dieselbe Nummer, egal wie sie notiert ist: „0171 1234567“, „+49 (0)171 123 45 67“ und „0049171-1234567“
 * ergeben „1711234567“. Danach wird gesucht und verglichen. Vorwahlen anderer Länder bleiben stehen.
 */
export const phoneKey = (phone: string) => phone.replace(/[^\d+]/g, "").replace(/^(\+|00)(49|43|41)?0*/, "").replace(/^0+/, "");

/** Wer nach einer Nummer sucht, bekommt sie in dieser Form zurück. Zwei Ziffern wären zu ungenau. */
export function searchedPhone(query: string) {
  const key = /^[\d\s()+/.-]+$/.test(query) ? phoneKey(query) : "";
  return key.length >= 3 ? key : null;
}

/** Zum Antippen und Anrufen. Die Null in „+49 (0)30 …“ wird aus dem Ausland nicht mitgewählt. */
export const phoneLink = (phone: string) => `tel:${phone.replace(/^(\+.*?)\(0\)/, "$1").replace(/[^\d+]/g, "")}`;
