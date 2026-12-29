/** Deutsche Namen für Zeitzonen: „Europe/Vienna“ → „Wien“, gruppiert nach „Europa“ */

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

export function zoneName(zone: string) {
  const place = zone.slice(zone.indexOf("/") + 1);
  return CITIES[place] ?? place.replace(/_/g, " ").replace(/\//g, ", ");
}

/** Alle Zeitzonen des Browsers nach Weltgegend, die eigene Gegend zuerst */
export function zoneGroups(current: string) {
  const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  const groups = new Map<string, string[]>();
  const own = region(current);
  groups.set(own, all.includes(current) ? [] : [current]);
  for (const zone of all) groups.set(region(zone), [...(groups.get(region(zone)) ?? []), zone]);
  return [...groups].map(([label, zones]) => ({ label, zones: zones.sort((a, b) => zoneName(a).localeCompare(zoneName(b), "de")) }));
}

function region(zone: string) {
  return REGIONS[zone.split("/")[0]] ?? "Weitere";
}
