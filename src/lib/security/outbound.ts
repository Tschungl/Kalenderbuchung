import { lookup as dnsLookup, type LookupAddress, type LookupOptions } from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP } from "node:net";

/**
 * Aufrufe an Adressen, die Kunden selbst eintragen (Webhooks). Interne Ziele sind gesperrt, sonst
 * könnte jemand über die App ins eigene Netz des Servers greifen. Geprüft wird die tatsächlich
 * verwendete IP-Adresse beim Verbindungsaufbau, nicht nur der Name.
 */
const blocked = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of [
  ["::", 128], ["::1", 128], ["64:ff9b::", 96], ["64:ff9b:1::", 48], ["100::", 64], ["2001::", 23], ["2001:db8::", 32],
  ["2002::", 16], ["fc00::", 7], ["fe80::", 10], ["fec0::", 10], ["ff00::", 8],
] as const) blocked.addSubnet(net, prefix, "ipv6");

export function isPrivateAddress(ip: string) {
  const family = isIP(ip);
  return family === 0 || blocked.check(ip, family === 6 ? "ipv6" : "ipv4");
}

/** Für den Betrieb im eigenen Firmennetz (WEBHOOK_ALLOW_PRIVATE=1) und lokal beim Entwickeln */
const privateAllowed = () => process.env.NODE_ENV !== "production" || process.env.WEBHOOK_ALLOW_PRIVATE === "1";

/** Grobe Prüfung schon beim Eintragen: https und keine offensichtlich interne Adresse. */
export function isPublicUrl(raw: string) {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.username || url.password) return false;
  if (privateAllowed()) return url.protocol === "https:" || url.protocol === "http:";
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (isIP(host)) return !isPrivateAddress(host);
  // Namen ohne Punkt sind Rechner im eigenen Netz, z.B. "db" oder "localhost"
  return host.includes(".") && !/\.(local|internal|localhost|lan|home|intranet|corp|arpa)$/.test(host);
}

export class BlockedTarget extends Error {
  constructor() {
    super("Ziel-Adresse nicht erlaubt (internes Netz)");
  }
}

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

function guardedLookup(hostname: string, options: LookupOptions, callback: LookupCallback) {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, []);
    if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address))) return callback(new BlockedTarget(), []);
    if (options.all) callback(null, addresses);
    else callback(null, addresses[0].address, addresses[0].family);
  });
}

/** POST an eine Kundenadresse: ohne Weiterleitungen, mit Zeitlimit. Liefert nur den Statuscode. */
export function postToCustomer(rawUrl: string, body: string, headers: Record<string, string>, timeoutMs = 5000): Promise<number> {
  return new Promise((resolve, reject) => {
    if (!isPublicUrl(rawUrl)) return reject(new BlockedTarget());
    const url = new URL(rawUrl);
    const client = url.protocol === "https:" ? https : http;
    const req = client.request(
      url,
      {
        method: "POST",
        headers: { ...headers, "Content-Length": Buffer.byteLength(body) },
        // Eigene Verbindung pro Aufruf: eine wiederverwendete hätte die Prüfung nicht durchlaufen
        agent: false,
        lookup: privateAllowed() ? undefined : (guardedLookup as typeof dnsLookup),
        signal: AbortSignal.timeout(timeoutMs),
      },
      (res) => {
        resolve(res.statusCode ?? 0);
        // Der Inhalt interessiert nicht
        res.destroy();
      },
    );
    req.on("error", (err) => reject(err.name === "AbortError" || err.name === "TimeoutError" ? new Error(`Keine Antwort nach ${timeoutMs / 1000} Sekunden`) : err));
    req.end(body);
  });
}
