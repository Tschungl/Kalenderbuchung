/** Internetadresse im Text. Satzzeichen dahinter gehören nicht dazu, Klammern nur, wenn sie in der Adresse wieder schließen. */
const LINK = /(https?:\/\/(?:\([^\s<>"()]*\)|[^\s<>"()])*(?:\([^\s<>"()]*\)|[^\s<>"()'.,;:!?\]}»“”…]))/i;

/** Zerlegt einen Text in gewöhnliche Stücke (gerade Stellen) und Internetadressen (ungerade Stellen) */
export const splitLinks = (text: string) => text.split(LINK);

/**
 * Endungen, die Mailprogramme auch ohne https:// anklickbar machen. Nicht dabei sind solche, die nach einem vergessenen
 * Leerzeichen oder in Firmennamen als Wort dastehen, etwa am, es, im, so oder kg (Müller & Co.KG).
 */
const ENDINGS =
  "com|net|org|info|biz|xyz|top|click|link|shop|store|online|site|website|space|live|life|club|vip|bid|loan|work|icu|app|dev|page|cloud|" +
  "at|be|bg|by|cc|ch|cn|co|cz|de|dk|ee|eu|fi|fr|gg|gr|hr|hu|io|it|jp|kr|li|lt|lu|lv|me|mx|nl|no|nu|pl|pt|pw|ro|rs|ru|se|si|sk|su|tk|to|tr|tv|ua|uk|us|ws";
/** „Dr.Li“ ist keine Internetadresse */
const TITLES = "dr|prof|mag|med|dipl|ing|hr|fr|st|mr|mrs|ms";
/** Der Rest der Adresse, ohne die Satzzeichen am Ende */
const REST = String.raw`\S*[^\s.,;:!?)\]}»“”…'"]`;
const START = String.raw`(?<![\p{L}\p{N}_.@-])[\p{L}\p{N}_.-]*[\p{L}\p{N}_-]`;
const WEB_ADDRESS = new RegExp(
  [
    String.raw`(?<![a-z0-9+.-])[a-z][a-z0-9+.-]*:\/\/${REST}`,
    String.raw`www\.${REST}`,
    // Mit Pfad dahinter ist es bei jeder Endung eine Adresse, etwa t.me/name
    String.raw`${START}\.\p{L}{2,}\/${REST}`,
    String.raw`${START}(?<=[\p{L}\p{N}_-]{2})(?<!(?<![\p{L}\p{N}])(?:${TITLES}))\.(?:${ENDINGS})(?![\p{L}\p{N}@])`,
  ].join("|"),
  "giu",
);

/** Ob ein Name eine Internet- oder E-Mail-Adresse enthält. Namen stehen in Mails an Dritte. */
export const mentionsLink = (name: string) => name.search(WEB_ADDRESS) >= 0 || /https?:|@\S+\.\S/i.test(name);

/** Der Text ohne Internetadressen, auch ohne solche, die erst ein Mailprogramm anklickbar macht */
export const withoutLinks = (text: string, instead: string) => text.replace(WEB_ADDRESS, instead);
