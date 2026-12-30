import { expect, it } from "vitest";
import { mentionsLink, splitLinks, withoutLinks } from "./links";

const linksIn = (text: string) => splitLinks(text).filter((_, i) => i % 2);

it("findet Internetadressen ohne die Satzzeichen dahinter", () => {
  expect(splitLinks("Anfahrt: https://firma.de/weg?a=1&b=2#oben. Bis bald!")).toEqual(["Anfahrt: ", "https://firma.de/weg?a=1&b=2#oben", ". Bis bald!"]);
  expect(linksIn("(siehe https://a.de/x), „http://b.de“ und HTTPS://C.DE/Y/?!")).toEqual(["https://a.de/x", "http://b.de", "HTTPS://C.DE/Y/"]);
  expect(linksIn("https://de.wikipedia.org/wiki/Bad_(Raum), https://a.de/(b)/c")).toEqual(["https://de.wikipedia.org/wiki/Bad_(Raum)", "https://a.de/(b)/c"]);
  expect(linksIn("https://a.de\nhttps://b.de")).toEqual(["https://a.de", "https://b.de"]);
});

it("macht aus anderem Text keine Links", () => {
  for (const text of ["", "firma.de", "javascript:alert(1)", "data:text/html,x", "https://", "https://)", "ftp://a.de"]) expect(splitLinks(text)).toEqual([text]);
  expect(linksIn('https://a.de/"onclick="x')).toEqual(["https://a.de/"]);
  // Bleibt auch bei sehr langem Unsinn schnell
  const started = performance.now();
  splitLinks(`https://a.de/${"(".repeat(50_000)}${".".repeat(50_000)}`);
  splitLinks("https://(((".repeat(20_000));
  expect(performance.now() - started).toBeLessThan(500);
});

it("erkennt Internetadressen in Namen, auch ohne https://", () => {
  for (const name of [
    "Gewinn auf http://boese.example", "ftp://a.b", "www.boese.example", "jetzt klicken boese.com", "BOESE.DE", "Anna boese.de.", "(boese.eu)", "müller-gewinnt.at", "x-y.boese.ch", ".boese.de", "-boese.me",
    "t.me/gewinn", "x.com/gewinn", "bit.ly/3xYz", "boese.museum/preis", "gewinn@boese.de", "gewinn@boese.museum", "http:boese",
  ]) expect(mentionsLink(name), name).toBe(true);
  for (const name of [
    "Dr. Ayşe Özil-Müller", "Dr.med. Kim", "Prof.Dr.Li", "Mag.Li", "J.P.Morgan", "M.de Vries", "A.Li", "St.Gallen", "Müller & Co.KG", "Müller GmbH & Co. KG", "Bibliothek e.V.", "Dipl.-Ing. Weber", "Anna M.Sc.", "John Smith Jr.",
    "Kim @ Firma", "Anna Weber (Einkauf)", "1. FC Köln", "Team 24/7", "Mo.-Fr.", "und/oder",
  ]) expect(mentionsLink(name), name).toBe(false);
});

it("nimmt Internetadressen aus einem Text heraus und lässt den Rest stehen", () => {
  const clean = (text: string) => withoutLinks(text, "[Link]");
  expect(clean("Unsere Seite: https://firma.de/umbau?a=1. Danke!")).toBe("Unsere Seite: [Link]. Danke!");
  expect(clean("Siehe www.firma.de, (firma.at/plan) und t.me/firma")).toBe("Siehe [Link], ([Link]) und [Link]");
  expect(clean("firma.de\nzweite Zeile")).toBe("[Link]\nzweite Zeile");
  expect(clean("<a href=\"https://boese.example/x\">hier</a>")).not.toContain("boese");
  // Eine Adresse zum Zurückschreiben ist kein Link, und Text ohne Adressen bleibt, wie er ist
  for (const text of ["Bitte auch Anna einladen: anna.weber@firma.de", "Es geht um z.B. Fenster, ca. 3.50 m hoch usw.\nDauer: 1.5 Std.", "Ich bin dabei.es geht am 3.4.um 10.30 Uhr los", "Mo./Di. oder Mi./Do.", ""]) expect(clean(text)).toBe(text);
  // Bleibt auch bei sehr langem Unsinn schnell
  const started = performance.now();
  for (const part of ["a", "a.", "a-", "..", "a://", "www.", "a.aa/", "aa.de", "@a.de", "(", "ä."]) clean(part.repeat(20_000));
  expect(performance.now() - started).toBeLessThan(500);
});
