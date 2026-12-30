import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Access } from "@/lib/bookingFilter";
import type { Actor } from "@/lib/bookingMails";
import { db } from "@/lib/db";
import { UserError } from "@/lib/formAction";
import { CURRENT_ORG_COOKIE } from "@/lib/org";
import { hashSessionToken } from "@/lib/security/sessionStore";
import { signedIn } from "@/lib/teamLanguage";

/** Für Dashboard-Seiten: angemeldeter User + aktuelle Organisation, sonst Weiterleitung zum Login.
 * Layout und Seite teilen sich das Ergebnis pro Anfrage. */
export const requireMember = cache(async () => {
  const session = await signedIn();
  if (!session?.user?.id) redirect("/login");
  const found = await db.user.findUnique({
    where: { id: session.user.id },
    include: { memberships: { include: { organization: { include: { _count: { select: { memberships: true } } } } }, orderBy: { createdAt: "asc" } } },
  });
  if (!found) redirect("/login");
  const { memberships, ...user } = found;
  const preferred = (await cookies()).get(CURRENT_ORG_COOKIE)?.value;
  const membership = memberships.find((m) => m.organizationId === preferred) ?? memberships[0];
  if (!membership) redirect("/onboarding");
  const { _count, ...org } = membership.organization;
  // Wer allein ist, kann die eigenen Termine niemandem übergeben
  return { user, membership, org, memberships, loneHost: _count.memberships > 1 ? undefined : user.id };
});

/** Kennung der eigenen Sitzung, so wie sie in der Datenbank steht */
export async function currentSessionToken() {
  const jar = await cookies();
  const token = (jar.get("__Secure-authjs.session-token") ?? jar.get("authjs.session-token"))?.value;
  return token ? hashSessionToken(token) : null;
}

export function canManage(role: string) {
  return role === "OWNER" || role === "ADMIN";
}

/** Mitglieder sehen je nach Einstellung der Organisation nur ihre eigenen Termine und Kunden */
export function accessOf({ org, user, membership }: { org: { id: string; membersSeeAll: boolean }; user: { id: string }; membership: { role: string } }): Access {
  return { organizationId: org.id, onlyHost: canManage(membership.role) || org.membersSeeAll ? undefined : user.id };
}

/** Gastgeber dürfen ihre eigenen Termine ändern, Inhaber und Admins alle. */
export const mayEdit = (booking: { hostId: string; coHostIds: string[] }, userId: string, role: string) =>
  canManage(role) || [booking.hostId, ...booking.coHostIds].includes(userId);

/** Die angemeldete Person, wenn sie den Termin fürs Team ändern darf. Ohne Anmeldung ist es ein Kunde. */
export async function editorOf(booking: { organizationId: string; hostId: string; coHostIds: string[] }): Promise<Actor | null> {
  const userId = (await signedIn())?.user?.id;
  if (!userId) return null;
  const membership = await db.membership.findUnique({
    where: { userId_organizationId: { userId, organizationId: booking.organizationId } },
    select: { role: true, user: { select: { name: true, email: true } }, organization: { select: { name: true } } },
  });
  if (!membership || !mayEdit(booking, userId, membership.role)) return null;
  return { userId, name: membership.user.name ?? membership.user.email ?? membership.organization.name };
}

/** Für Seiten, die nur Inhaber und Admins öffnen dürfen */
export async function requireManagerPage() {
  const ctx = await requireMember();
  if (!canManage(ctx.membership.role)) redirect("/dashboard");
  return ctx;
}

/** Für Aktionen, die nur Inhaber und Admins ausführen dürfen */
export async function requireManager() {
  const ctx = await requireMember();
  if (!canManage(ctx.membership.role)) throw new UserError("Dafür fehlt dir die Berechtigung.", "You don’t have permission to do this.");
  return ctx;
}
