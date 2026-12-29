import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { UserError } from "@/lib/formAction";
import { CURRENT_ORG_COOKIE } from "@/lib/org";

/** Für Dashboard-Seiten: angemeldeter User + aktuelle Organisation, sonst Weiterleitung zum Login.
 * Layout und Seite teilen sich das Ergebnis pro Anfrage. */
export const requireMember = cache(async () => {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const found = await db.user.findUnique({
    where: { id: session.user.id },
    include: { memberships: { include: { organization: true }, orderBy: { createdAt: "asc" } } },
  });
  if (!found) redirect("/login");
  const { memberships, ...user } = found;
  const preferred = (await cookies()).get(CURRENT_ORG_COOKIE)?.value;
  const membership = memberships.find((m) => m.organizationId === preferred) ?? memberships[0];
  if (!membership) redirect("/onboarding");
  return { user, membership, org: membership.organization, memberships };
});

export function canManage(role: string) {
  return role === "OWNER" || role === "ADMIN";
}

/**
 * Darf die angemeldete Person den Termin fürs Team ändern? Gastgeber dürfen das bei ihren Terminen,
 * Inhaber und Admins bei allen. Ohne Anmeldung ist es ein Kunde.
 */
export async function managesBooking(manageToken: string): Promise<boolean> {
  const userId = (await auth())?.user?.id;
  if (!userId) return false;
  const booking = await db.booking.findUnique({
    where: { manageToken },
    select: { hostId: true, coHostIds: true, organization: { select: { memberships: { where: { userId }, select: { role: true } } } } },
  });
  const membership = booking?.organization.memberships[0];
  return !!membership && (canManage(membership.role) || [booking.hostId, ...booking.coHostIds].includes(userId));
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
  if (!canManage(ctx.membership.role)) throw new UserError("Dafür fehlt dir die Berechtigung.");
  return ctx;
}
