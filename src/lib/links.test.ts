import { expect, it } from "vitest";
import { splitLinks } from "./links";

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
