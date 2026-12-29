/** Nullzeichen und halbe Zeichen lehnt die Datenbank ab. In echten Eingaben kommen sie nicht vor. */
export const storable = (text: string) => text.replaceAll("\0", "").toWellFormed();
