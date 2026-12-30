/** Manche Programme schneiden längere Links ab, dann fehlten Empfänger */
const MAX_LENGTH = 1800;

/**
 * Link, der eine E-Mail an alle öffnet. Sie stehen in der Blindkopie, damit sie voneinander nichts erfahren.
 * null = keine Adressen oder zu viele für einen Link
 */
export function mailToAll(addresses: string[], subject: string) {
  if (!addresses.length) return null;
  const link = `mailto:?bcc=${addresses.map(encodeURIComponent).join(",")}&subject=${encodeURIComponent(subject)}`;
  return link.length <= MAX_LENGTH ? link : null;
}
