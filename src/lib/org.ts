import type { Language } from "@prisma/client";
import { note } from "@/lib/activity";
import { knownAs } from "@/lib/addresses";
import { appUrl } from "@/lib/appUrl";
import { db } from "@/lib/db";
import { DEFAULT_WEEKLY } from "@/lib/availability";
import { maySignUp } from "@/lib/signup";
import { slugify } from "@/lib/slug";
import { both, teamTexts } from "@/lib/texts/team";

/** Pfade, die nicht als Organisations-Slug vergeben werden dürfen. */
const RESERVED = new Set(["api", "dashboard", "booking", "login", "invite", "onboarding", "verhandlung", "_next", "favicon.ico", "admin", "embed", "embed.js", "site", "robots.txt"]);

/**
 * Eine freie Adresse. Auch die früheren einer anderen Organisation sind vergeben, sonst landeten deren Kunden bei jemand anderem.
 * `ownId`: Die eigenen früheren gehen.
 */
export async function uniqueOrgSlug(base: string, ownId?: string): Promise<string> {
  const root = slugify(base);
  let candidate = RESERVED.has(root) ? `${root}-team` : root;
  for (let i = 2; await db.organization.findFirst({ where: { ...knownAs(candidate), id: { not: ownId } }, select: { id: true } }); i++) {
    candidate = `${root}-${i}`;
  }
  return candidate;
}

/**
 * Wird beim ersten Login aufgerufen.
 * Wer eingeladen wurde, tritt den einladenden Organisationen bei. Das geht nur von selbst, wenn die
 * E-Mail-Adresse bewiesen ist; sonst zählt allein der Link aus der Einladungsmail.
 * Alle anderen bekommen eine eigene Organisation mit erstem Meeting-Typ, sofern sie eine anlegen dürfen.
 */
export async function bootstrapNewUser(
  user: { id: string; name?: string | null; email?: string | null },
  { emailProven = true, language = "DE" }: { emailProven?: boolean; language?: Language } = {},
) {
  const t = teamTexts(language);
  await db.user.update({ where: { id: user.id }, data: { language } });
  await db.schedule.create({
    data: { userId: user.id, timeZone: "Europe/Berlin", weekly: DEFAULT_WEEKLY, holidays: "DE" },
  });

  if (user.email) {
    if (emailProven) {
      if ((await acceptPendingInvitations(user.id, user.email)) > 0) return null;
    } else if (await db.invitation.count({ where: openInvitation(user.email) })) {
      return null;
    }
  }
  if (!maySignUp({ email: user.email, emailVerified: emailProven ? new Date() : null })) return null;

  const displayName = user.name || user.email?.split("@")[0] || t("Mein Team", "My team");
  const slug = await uniqueOrgSlug(displayName);
  return db.organization.create({
    data: {
      name: displayName,
      slug,
      // Wer Englisch spricht, hat meist auch englische Kunden. Ändern lässt es sich unter Gestaltung.
      ...(language === "EN" && { language }),
      memberships: { create: { userId: user.id, role: "OWNER" } },
      eventTypes: {
        create: {
          slug: "30min",
          title: t("30 Minuten Gespräch", "30 minute meeting"),
          description: t("Kurzes Kennenlernen per Videokonferenz.", "A short introduction by video call."),
          durationMin: 30,
          hosts: { create: { userId: user.id } },
        },
      },
    },
  });
}

const openInvitation = (email: string) => ({ email: email.toLowerCase(), acceptedAt: null, expiresAt: { gt: new Date() } });

/** Nimmt alle offenen, gültigen Einladungen für diese E-Mail an. Gibt die Anzahl zurück. */
export async function acceptPendingInvitations(userId: string, email: string) {
  let accepted = 0;
  for (const inv of await db.invitation.findMany({ where: openInvitation(email), select: { id: true } })) {
    if (await acceptInvitation(inv.id, userId)) accepted++;
  }
  return accepted;
}

/** Jede Einladung gilt genau einmal, auch wenn zwei Personen den Link gleichzeitig benutzen. */
export async function acceptInvitation(invitationId: string, userId: string) {
  const membership = await db.$transaction(async (tx) => {
    const { count } = await tx.invitation.updateMany({
      where: { id: invitationId, acceptedAt: null, expiresAt: { gt: new Date() } },
      data: { acceptedAt: new Date() },
    });
    if (!count) return null;
    const inv = await tx.invitation.findUniqueOrThrow({ where: { id: invitationId } });
    return tx.membership.upsert({
      where: { userId_organizationId: { userId, organizationId: inv.organizationId } },
      create: { userId, organizationId: inv.organizationId, role: inv.role },
      update: {},
    });
  });
  if (membership) await note(membership.organizationId, { id: userId }, { area: "team", text: both("ist dem Team beigetreten", "joined the team") });
  return membership;
}

export const CURRENT_ORG_COOKIE = "current_org";

/** Merkt sich, in welcher Organisation jemand gerade arbeitet (für cookies().set) */
export const currentOrgCookie = (organizationId: string) => ({
  name: CURRENT_ORG_COOKIE,
  value: organizationId,
  httpOnly: true,
  sameSite: "lax" as const,
  secure: appUrl().startsWith("https://"),
  path: "/",
  maxAge: 31536000,
});
