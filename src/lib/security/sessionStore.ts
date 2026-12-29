import { createHash } from "node:crypto";
import type { Adapter, AdapterAccount } from "next-auth/adapters";
import { PrismaAdapter } from "@auth/prisma-adapter";
import type { PrismaClient } from "@prisma/client";
import { encryptSecret, isEncrypted } from "./crypto";

/**
 * Speicher für Anmeldungen. In der Datenbank liegen nur Prüfsummen der Sitzungs-Kennungen und
 * verschlüsselte Kalender-Zugänge: Mit einer Kopie der Datenbank kann sich niemand anmelden.
 */
const HASHED = "h1:";
export const hashSessionToken = (token: string) => HASHED + createHash("sha256").update(token).digest("hex");

export function secureAdapter(db: PrismaClient): Adapter {
  const base = PrismaAdapter(db);
  return {
    ...base,
    async linkAccount(account: AdapterAccount) {
      // Das ID-Token enthält Name und Adresse und wird nach der Anmeldung nicht mehr gebraucht
      const { id_token: _unused, ...data } = account;
      await base.linkAccount!({
        ...data,
        access_token: encryptSecret(account.access_token) ?? undefined,
        refresh_token: encryptSecret(account.refresh_token) ?? undefined,
      } as AdapterAccount);
    },
    async createSession(session) {
      await base.createSession!({ ...session, sessionToken: hashSessionToken(session.sessionToken) });
      return session;
    },
    async getSessionAndUser(sessionToken) {
      const found = await base.getSessionAndUser!(hashSessionToken(sessionToken));
      return found && { ...found, session: { ...found.session, sessionToken } };
    },
    async updateSession(session) {
      const updated = await base.updateSession!({ ...session, sessionToken: hashSessionToken(session.sessionToken) });
      return updated && { ...updated, sessionToken: session.sessionToken };
    },
    async deleteSession(sessionToken) {
      // Schon gelöscht (z.B. in einem anderen Tab abgemeldet) ist kein Fehler
      await db.session.deleteMany({ where: { sessionToken: hashSessionToken(sessionToken) } });
    },
  };
}

/**
 * Schützt Altbestände: läuft bei jedem Start und ändert nur, was noch im Klartext vorliegt.
 * Jede Änderung ist an den gelesenen Wert gebunden, damit ein gleichzeitig erneuertes Token
 * nicht mit dem alten überschrieben wird.
 */
export async function protectStoredSecrets(db: PrismaClient) {
  const sessions = await db.$executeRaw`
    UPDATE "Session" SET "sessionToken" = ${HASHED} || encode(sha256(convert_to("sessionToken", 'UTF8')), 'hex')
    WHERE "sessionToken" NOT LIKE ${`${HASHED}%`}`;

  const plain = (v: string | null) => !!v && !isEncrypted(v);
  let accounts = 0;
  for (const a of await db.account.findMany({
    where: {
      OR: [
        { access_token: { not: null }, NOT: { access_token: { startsWith: "enc1:" } } },
        { refresh_token: { not: null }, NOT: { refresh_token: { startsWith: "enc1:" } } },
        { id_token: { not: null } },
      ],
    },
  })) {
    const { count } = await db.account.updateMany({
      where: { provider: a.provider, providerAccountId: a.providerAccountId, access_token: a.access_token, refresh_token: a.refresh_token },
      data: { access_token: encryptSecret(a.access_token), refresh_token: encryptSecret(a.refresh_token), id_token: null },
    });
    accounts += count;
  }

  let zoom = 0;
  for (const z of await db.zoomConnection.findMany()) {
    if (!plain(z.accessToken) && !plain(z.refreshToken)) continue;
    const { count } = await db.zoomConnection.updateMany({
      where: { id: z.id, accessToken: z.accessToken, refreshToken: z.refreshToken },
      data: { accessToken: encryptSecret(z.accessToken), refreshToken: encryptSecret(z.refreshToken) },
    });
    zoom += count;
  }

  let webhooks = 0;
  for (const w of await db.webhook.findMany({ where: { NOT: { secret: { startsWith: "enc1:" } } } })) {
    const { count } = await db.webhook.updateMany({ where: { id: w.id, secret: w.secret }, data: { secret: encryptSecret(w.secret) } });
    webhooks += count;
  }
  return { sessions, accounts, zoom, webhooks };
}
