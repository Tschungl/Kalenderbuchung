import type { Account } from "@prisma/client";
import { appUrl } from "@/lib/appUrl";
import { getBusy } from "@/lib/calendar";
import { PROVIDER_LABEL, demoCalendar, providerOf } from "@/lib/calendarAccounts";
import { problemText } from "@/lib/calendarProblems";
import { db } from "@/lib/db";
import { writePerson } from "@/lib/personalMail";

/** So lange bleibt Zeit, eine Störung selbst zu beheben, bevor eine Mail kommt */
const GRACE_MIN = 5;
const PARALLEL = 5;
const DAY = 86_400_000;

/** Fragt die Kalender aller Gastgeber ab, damit eine abgelaufene Verbindung auffällt, bevor Kunden keine Zeiten mehr finden. */
export async function checkCalendars() {
  if (demoCalendar()) return;
  const hosts = await db.user.findMany({ where: { hostOf: { some: { eventType: { active: true } } }, accounts: { some: {} } }, select: { id: true } });
  const now = new Date();
  for (let i = 0; i < hosts.length; i += PARALLEL) {
    // Was nicht klappt, steht danach am Konto (siehe src/lib/calendarHealth.ts)
    await Promise.allSettled(hosts.slice(i, i + PARALLEL).map((h) => getBusy(h.id, now, new Date(now.getTime() + DAY))));
  }
}

type Broken = Pick<Account, "userId" | "provider" | "email" | "problem">;

/** Schreibt allen, deren Kalender nicht mehr lesbar ist. Jede Störung nur einmal und höchstens eine Mail am Tag. */
export async function reportBrokenCalendars(now = new Date()): Promise<number> {
  const broken = await db.$queryRaw<Broken[]>`
    UPDATE "Account" SET "problemMailedAt" = ${now}
    WHERE "problem" IS NOT NULL AND "problemSince" < ${new Date(now.getTime() - GRACE_MIN * 60_000)}
      AND ("problemMailedAt" IS NULL OR ("problemMailedAt" < "problemSince" AND "problemMailedAt" < ${new Date(now.getTime() - DAY)}))
    RETURNING "userId", "provider", "email", "problem"`;
  for (const account of broken) await mailOwner(account);
  return broken.length;
}

async function mailOwner({ userId, provider, email, problem }: Broken) {
  const kind = providerOf({ provider });
  const locked = problem === "write";
  await writePerson(userId, (t) => {
    const label = t(PROVIDER_LABEL[kind]);
    return {
    subject: locked ? t(`Bitte prüfen: In deinen ${label} lässt sich nichts eintragen`, `Please check: nothing can be added to your ${label}`) : t(`Bitte prüfen: ${label} ist nicht mehr lesbar`, `Please check: ${label} can no longer be read`),
    title: locked ? t("In deinen Kalender lässt sich nichts eintragen", "Nothing can be added to your calendar") : t("Dein Kalender ist nicht mehr lesbar", "Your calendar can no longer be read"),
    paragraphs: [
      t(problemText(problem!, kind)),
      t(`Bis dahin zeigt die Buchungsseite keine freien Zeiten mit dir, ${locked ? "denn jede Buchung würde scheitern" : "damit niemand doppelt bucht"}.`, `Until then, the booking page shows no free times with you, ${locked ? "because every booking would fail" : "so that no one double-books"}.`),
    ],
    facts: [{ label: t("Kalender", "Calendar"), value: email ? `${label} (${email})` : label }],
    action: { label: t("Kalender prüfen", "Check calendar"), href: `${appUrl()}/dashboard/availability#kalender` },
    };
  });
}
