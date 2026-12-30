"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { UserError, formAction } from "@/lib/formAction";
import { appUrl } from "@/lib/appUrl";
import { sendMail } from "@/lib/mail";
import { forTeam, renderMail } from "@/lib/mailLayout";
import { lockMembers, ownerCount } from "@/lib/members";
import { currentOrgCookie, uniqueOrgSlug } from "@/lib/org";
import { take } from "@/lib/security/rateLimit";
import { canManage, requireManager, requireMember } from "@/lib/session";
import { maySignUp } from "@/lib/signup";
import { slugify } from "@/lib/slug";
import { renamed } from "@/lib/addresses";
import { emailSchema, nameSchema } from "@/lib/validation";
import { auth } from "@/auth";

const INVITE_DAYS = 7;
const RoleSchema = z.enum(["OWNER", "ADMIN", "MEMBER"]);

export const inviteMember = formAction(async (formData: FormData) => {
  const { org, user, membership } = await requireManager();
  const email = emailSchema.parse(formData.get("email"));
  const role = RoleSchema.parse(formData.get("role") ?? "MEMBER");
  if (role === "OWNER" && membership.role !== "OWNER") throw new UserError("Nur Inhaber können Inhaber einladen.");

  const alreadyMember = await db.membership.findFirst({ where: { organizationId: org.id, user: { email } } });
  if (alreadyMember) throw new UserError(`${email} ist bereits Mitglied.`);
  if (!take("invite", org.id).ok) throw new UserError("Das waren sehr viele Einladungen. Bitte in einer Stunde weitermachen.");

  // Offene Einladung an dieselbe Adresse ersetzen
  await db.invitation.deleteMany({ where: { organizationId: org.id, email, acceptedAt: null } });
  const invitation = await db.invitation.create({
    data: {
      organizationId: org.id,
      email,
      role,
      invitedById: user.id,
      expiresAt: new Date(Date.now() + INVITE_DAYS * 24 * 3600_000),
    },
  });
  revalidatePath("/dashboard/team");
  const mail = renderMail(
    {
      subject: `Einladung zu ${org.name}`,
      title: `Einladung ins Team „${org.name}“`,
      greeting: "Hallo,",
      paragraphs: [
        `${user.name ?? user.email} lädt dich ein, dem Team "${org.name}" beizutreten.`,
        "Nach dem Beitritt kannst du deinen Kalender (Google oder Outlook) verbinden und Termine annehmen.",
      ],
      action: { label: "Einladung annehmen", href: `${appUrl()}/invite/${invitation.token}` },
      note: `Der Link ist ${INVITE_DAYS} Tage gültig.`,
    },
    forTeam(org),
  );
  const delivered = await sendMail(email, mail.subject, mail.text, mail.html).catch((err) => {
    console.error("[team] Einladungsmail fehlgeschlagen", err);
    return false;
  });
  // Die Einladung gilt auch ohne Mail, der Link steht unten auf der Seite
  return delivered ? "Einladung verschickt" : "Einladung angelegt, aber die Mail ging nicht raus. Kopiere den Link unten und schicke ihn selbst.";
});

export const revokeInvitation = formAction(async (invitationId: string, _formData: FormData) => {
  const { org } = await requireManager();
  await db.invitation.deleteMany({ where: { id: invitationId, organizationId: org.id, acceptedAt: null } });
  revalidatePath("/dashboard/team");
  return "Einladung zurückgezogen";
});

export const changeRole = formAction(async (membershipId: string, formData: FormData) => {
  const { org, membership: me } = await requireManager();
  const role = RoleSchema.parse(formData.get("role"));
  await db.$transaction(async (tx) => {
    await lockMembers(tx, org.id);
    const target = await tx.membership.findFirst({ where: { id: membershipId, organizationId: org.id } });
    if (!target) throw new UserError("Diese Person ist nicht mehr im Team.");
    if ((target.role === "OWNER" || role === "OWNER") && me.role !== "OWNER") {
      throw new UserError("Nur Inhaber können Inhaber-Rollen ändern.");
    }
    if (target.role === "OWNER" && role !== "OWNER" && (await ownerCount(tx, org.id)) <= 1) {
      throw new UserError("Die Organisation braucht mindestens einen Inhaber.");
    }
    await tx.membership.update({ where: { id: target.id }, data: { role } });
  });
  revalidatePath("/dashboard/team");
  return "Rolle geändert";
});

/** Entfernt jemanden aus dem Team. Die eigene Mitgliedschaft kann jeder selbst beenden. */
export const removeMember = formAction(async (membershipId: string, _formData: FormData) => {
  const { org, membership: me } = await requireMember();
  if (membershipId !== me.id && !canManage(me.role)) throw new UserError("Dafür fehlt dir die Berechtigung.");
  const target = await db.$transaction(async (tx) => {
    await lockMembers(tx, org.id);
    const found = await tx.membership.findFirst({ where: { id: membershipId, organizationId: org.id } });
    if (!found) throw new UserError("Diese Person ist nicht mehr im Team.");
    if (found.role === "OWNER" && me.role !== "OWNER") throw new UserError("Nur Inhaber können Inhaber entfernen.");
    if (found.role === "OWNER" && (await ownerCount(tx, org.id)) <= 1) {
      throw new UserError("Die Organisation braucht mindestens einen Inhaber. Gib die Rolle zuerst weiter.");
    }
    // Aus allen Meeting-Typen dieser Organisation austragen
    await tx.eventTypeHost.deleteMany({ where: { userId: found.userId, eventType: { organizationId: org.id } } });
    return tx.membership.delete({ where: { id: found.id } });
  });
  revalidatePath("/dashboard/team");
  if (target.userId === me.userId) redirect("/dashboard");
  return "Mitglied entfernt";
});

export async function switchOrganization(orgId: string) {
  const { user } = await requireMember();
  const m = await db.membership.findUnique({
    where: { userId_organizationId: { userId: user.id, organizationId: String(orgId) } },
  });
  if (!m) throw new UserError("Kein Mitglied dieser Organisation");
  (await cookies()).set(currentOrgCookie(orgId));
  redirect("/dashboard");
}

const OrgSettings = z.object({
  name: nameSchema,
  slug: z.string().trim().min(2).max(40),
});

export const updateOrganization = formAction(async (formData: FormData) => {
  const { org } = await requireManager();
  const data = OrgSettings.parse(Object.fromEntries(formData));
  let slug = slugify(data.slug);
  if (slug !== org.slug) slug = await uniqueOrgSlug(slug, org.id);
  await db.organization.update({
    where: { id: org.id },
    data: { name: data.name, ...renamed(org, slug) },
  });
  revalidatePath("/dashboard", "layout");
});

/** Eigene neue Organisation anlegen (z.B. zweite Firma oder nach Austritt). */
export const createOrganization = formAction(async (formData: FormData) => {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const name = nameSchema.parse(formData.get("name"));
  if (!maySignUp(await db.user.findUniqueOrThrow({ where: { id: session.user.id } }))) throw new UserError("Neue Organisationen legt auf diesem Server nur der Betreiber an.");
  if (!take("organization", session.user.id).ok) throw new UserError("Heute sind keine weiteren Organisationen möglich.");
  const org = await db.organization.create({
    data: {
      name,
      slug: await uniqueOrgSlug(name),
      memberships: { create: { userId: session.user.id, role: "OWNER" } },
    },
  });
  (await cookies()).set(currentOrgCookie(org.id));
  redirect("/dashboard");
});
