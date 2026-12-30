/**
 * Tippfehler im hinteren Teil einer E-Mail-Adresse, z.B. „@gmial.com“. Die Bestätigung käme sonst nie an, und niemand
 * merkt es. Lieber einmal zu wenig nachfragen: Firmen heißen oft fast wie ein Anbieter, deshalb zählen nur längere Namen.
 */

/** Große Anbieter und ihre Endungen */
const PROVIDERS: Record<string, string[]> = {
  gmail: ["com"],
  googlemail: ["com"],
  outlook: ["com", "de"],
  hotmail: ["com", "de"],
  icloud: ["com"],
  yahoo: ["com", "de"],
  "t-online": ["de"],
  freenet: ["de"],
};
/** Gibt es wirklich, sieht aber aus wie vertippt */
const REAL = ["mail.com", "email.com", "ymail.com", "cloud.com"];
/** Diese Endungen gibt es nicht */
const ENDINGS: Record<string, string> = {
  con: "com", cmo: "com", ocm: "com", vom: "com", xom: "com", cim: "com", coom: "com", comm: "com",
  d: "de", ed: "de", dee: "de", deu: "de",
};

/** Fehlt ein Buchstabe, ist einer zu viel oder falsch, oder sind zwei benachbarte vertauscht? */
function oneTypoApart(a: string, b: string) {
  if (a.length > b.length) [a, b] = [b, a];
  if (a === b || b.length - a.length > 1) return false;
  let i = 0;
  while (a[i] === b[i]) i++;
  if (a.length < b.length) return a.slice(i) === b.slice(i + 1);
  return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}

/** Die Adresse, die wahrscheinlich gemeint war, oder null */
export function likelyEmail(email: string): string | null {
  const [, person, host] = email.trim().match(/^(.+)@([^@\s]+)$/) ?? [];
  if (!person) return null;
  const typed = host.toLowerCase();
  const labels = typed.replace(/^t\.online\./, "t-online.").split(".");
  const last = labels.length - 1;
  if (last < 1) return null;
  labels[last] = Object.hasOwn(ENDINGS, labels[last]) ? ENDINGS[labels[last]] : labels[last];
  if (last === 1 && !REAL.includes(labels.join("."))) {
    labels[0] = Object.keys(PROVIDERS).find((name) => PROVIDERS[name].includes(labels[1]) && oneTypoApart(labels[0], name)) ?? labels[0];
  }
  const meant = labels.join(".");
  return meant === typed ? null : `${person}@${meant}`;
}
