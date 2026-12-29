/** Namen für Zeitzonen: „Europe/Vienna“ → „Wien“, gruppiert nach „Europa“, auf Englisch „Vienna“ und „Europe“ */
import type { Locale } from "@/lib/texts/voice";

const REGIONS: Record<string, string> = {
  Europe: "Europa",
  America: "Amerika",
  Asia: "Asien",
  Africa: "Afrika",
  Australia: "Australien",
  Pacific: "Pazifik",
  Atlantic: "Atlantik",
  Indian: "Indischer Ozean",
  Antarctica: "Antarktis",
  Arctic: "Arktis",
};

const CITIES: Record<string, string> = {
  Athens: "Athen", Belgrade: "Belgrad", Brussels: "Brüssel", Bucharest: "Bukarest", Copenhagen: "Kopenhagen", Kiev: "Kiew", Kyiv: "Kiew",
  Lisbon: "Lissabon", Luxembourg: "Luxemburg", Moscow: "Moskau", Prague: "Prag", Rome: "Rom", Vienna: "Wien", Warsaw: "Warschau",
  Zurich: "Zürich", Cairo: "Kairo", Hong_Kong: "Hongkong", Jerusalem: "Jerusalem", Singapore: "Singapur", Tokyo: "Tokio",
  Mexico_City: "Mexiko-Stadt", Sao_Paulo: "São Paulo", Canary: "Kanaren", Azores: "Azoren",
};

export function zoneName(zone: string, locale: Locale = "de-DE") {
  const place = zone.slice(zone.indexOf("/") + 1);
  return (locale === "de-DE" && CITIES[place]) || place.replace(/_/g, " ").replace(/\//g, ", ");
}

/** Alle Zeitzonen des Browsers nach Weltgegend, die eigene Gegend zuerst */
export function zoneGroups(current: string, locale: Locale = "de-DE") {
  const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  const groups = new Map<string, string[]>();
  const own = region(current, locale);
  groups.set(own, all.includes(current) ? [] : [current]);
  for (const zone of all) groups.set(region(zone, locale), [...(groups.get(region(zone, locale)) ?? []), zone]);
  return [...groups].map(([label, zones]) => ({ label, zones: zones.sort((a, b) => zoneName(a, locale).localeCompare(zoneName(b, locale), locale)) }));
}

function region(zone: string, locale: Locale) {
  const key = zone.split("/")[0];
  if (!REGIONS[key]) return locale === "de-DE" ? "Weitere" : "Other";
  return locale === "de-DE" ? REGIONS[key] : key === "Indian" ? "Indian Ocean" : key;
}
