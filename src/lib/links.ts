/** Internetadresse im Text. Satzzeichen dahinter gehören nicht dazu, Klammern nur, wenn sie in der Adresse wieder schließen. */
const LINK = /(https?:\/\/(?:\([^\s<>"()]*\)|[^\s<>"()])*(?:\([^\s<>"()]*\)|[^\s<>"()'.,;:!?\]}»“”…]))/i;

/** Zerlegt einen Text in gewöhnliche Stücke (gerade Stellen) und Internetadressen (ungerade Stellen) */
export const splitLinks = (text: string) => text.split(LINK);
