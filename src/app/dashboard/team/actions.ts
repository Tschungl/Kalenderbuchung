"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { alertAboutRole } from "@/lib/accessAlert";
import { note } from "@/lib/activity";
import { db } from "@/lib/db";
import { UserError, formAction } from "@/lib/formAction";
import { appUrl } from "@/lib/appUrl";
import { sendMail } from "@/lib/mail";
import { forTeam, renderMail } from "@/lib/mailLayout";
import { lockMembers, ownerCount } from "@/lib/members";
import { currentOrgCookie, uniqueOrgSlug } from "@/lib/org";
import { ROLE_LABEL } from "@/lib/roles";
import { take } from "@/lib/security/rateLimit";
import { canManage, requireManager, requireMember } from "@/lib/session";
import { maySignUp } from "@/lib/signup";
import { slugify } from "@/lib/slug";
import { renamed } from "@/lib/addresses";
import { both, teamTexts } from "@/lib/texts/team";
import { emailSchema, nameSchema } from "@/lib/validation";
import { auth } from "@/auth";

const INVITE_DAYS = 7;
const RoleSchema = z.enum(["OWNER", "ADMIN", "MEMBER"]);

export const inviteMember = formAction(async (formData: FormData) => {
  const { org, user, membership } = await requireManager();
  const email = emailSchema.parse(formData.get("email"));
  const role = RoleSchema.parse(formData.get("role") ?? "MEMBER");
  if (role === "OWNER" && membership.role !== "OWNER") throw new UserError("Nur Inhaber können Inhaber einladen.", "Only owners can invite owners.");

  const alreadyMember = await db.membership.findFirst({ where: { organizationId: org.id, user: { email } } });
  if (alreadyMember) throw new UserError(`${email} ist bereits Mitglied.`, `${email} is already a member.`);
  if (!take("invite", org.id).ok) throw new UserError("Das waren sehr viele Einladungen. Bitte in einer Stunde weitermachen.", "That was a lot of invitations. Please continue in an hour.");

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
  await note(org.id, user, { area: "team", text: both(`hat ${email} als ${ROLE_LABEL[role].de} eingeladen`, `invited ${email} as ${ROLE_LABEL[role].en}`) });
  await alertAboutRole(org, user, { role, text: both(`${email} als ${ROLE_LABEL[role].de} eingeladen`, `invited ${email} as ${ROLE_LABEL[role].en}`), undo: both("zieh die Einladung zurück", "withdraw the invitation") });
  revalidatePath("/dashboard/team");
  // Wer eingeladen wird, hat noch keine Sprache gewählt. Die Mail kommt in der Sprache der Person, die einlädt.
  const t = teamTexts(user.language);
  const mail = renderMail(
    {
      lang: t.lang,
      subject: t(`Einladung zu ${org.name}`, `Invitation to ${org.name}`),
      title: t(`Einladung ins Team „${org.name}“`, `Invitation to join the team “${org.name}”`),
      greeting: t("Hallo,", "Hello,"),
      paragraphs: [
        t(`${user.name ?? user.email} lädt dich ein, dem Team "${org.name}" beizutreten.`, `${user.name ?? user.email} has invited you to join the team “${org.name}”.`),
        t("Nach dem Beitritt kannst du deinen Kalender (Google oder Outlook) verbinden und Termine annehmen.", "Once you have joined, you can connect your calendar (Google or Outlook) and take appointments."),
      ],
      action: { label: t("Einladung annehmen", "Accept invitation"), href: `${appUrl()}/invite/${invitation.token}${t.language === "EN" ? "?lang=en" : ""}` },
      note: t(`Der Link ist ${INVITE_DAYS} Tage gültig.`, `The link is valid for ${INVITE_DAYS} days.`),
    },
    forTeam(org),
  );
  const delivered = await sendMail(email, mail.subject, mail.text, mail.html).catch((err) => {
    console.error("[team] Einladungsmail fehlgeschlagen", err);
    return false;
  });
  // Die Einladung gilt auch ohne Mail, der Link steht unten auf der Seite
  return delivered ? both("Einladung verschickt", "Invitation sent") : both("Einladung angelegt, aber die Mail ging nicht raus. Kopiere den Link unten und schicke ihn selbst.", "The invitation has been created, but the email could not be sent. Copy the link below and send it yourself.");
});

export const revokeInvitation = formAction(async (invitationId: string, _formData: FormData) => {
  const { org, user } = await requireManager();
  const open = { id: invitationId, organizationId: org.id, acceptedAt: null };
  const invitation = await db.invitation.findFirst({ where: open, select: { email: true } });
  const { count } = await db.invitation.deleteMany({ where: open });
  if (count) await note(org.id, user, { area: "team", text: both(`hat die Einladung an ${invitation?.email} zurückgezogen`, `withdrew the invitation to ${invitation?.email}`) });
  revalidatePath("/dashboard/team");
  return both("Einladung zurückgezogen", "Invitation withdrawn");
});

export const changeRole = formAction(async (membershipId: string, formData: FormData) => {
  const { org, user, membership: me } = await requireManager();
  const role = RoleSchema.parse(formData.get("role"));
  const target = await db.$transaction(async (tx) => {
    await lockMembers(tx, org.id);
    const target = await tx.membership.findFirst({ where: { id: membershipId, organizationId: org.id }, include: { user: { select: { name: true, email: true } } } });
    if (!target) throw new UserError("Diese Person ist nicht mehr im Team.", "This person is no longer in the team.");
    if ((target.role === "OWNER" || role === "OWNER") && me.role !== "OWNER") {
      throw new UserError("Nur Inhaber können Inhaber-Rollen ändern.", "Only owners can change the role of owners.");
    }
    if (target.role === "OWNER" && role !== "OWNER" && (await ownerCount(tx, org.id)) <= 1) {
      throw new UserError("Die Organisation braucht mindestens einen Inhaber.", "The organisation needs at least one owner.");
    }
    await tx.membership.update({ where: { id: target.id }, data: { role } });
    return target;
  });
  if (target.role !== role) {
    await note(org.id, user, { area: "team", text: both(`hat die Rolle von {0} geändert: ${ROLE_LABEL[role].de} statt ${ROLE_LABEL[target.role].de}`, `changed the role of {0}: ${ROLE_LABEL[role].en} instead of ${ROLE_LABEL[target.role].en}`), people: [target.userId] });
    await alertAboutRole(org, user, { role, text: both(`${target.user.name ?? target.user.email} zum ${ROLE_LABEL[role].de} gemacht`, `made ${target.user.name ?? target.user.email} ${ROLE_LABEL[role].en}`), undo: both("ändere die Rolle zurück", "change the role back") });
  }
  revalidatePath("/dashboard/team");
  return both("Rolle geändert", "Role changed");
});

/** Entfernt jemanden aus dem Team. Die eigene Mitgliedschaft kann jeder selbst beenden. */
export const removeMember = formAction(async (membershipId: string, _formData: FormData) => {
  const { org, membership: me } = await requireMember();
  if (membershipId !== me.id && !canManage(me.role)) throw new UserError("Dafür fehlt dir die Berechtigung.", "You don’t have permission to do this.");
  const target = await db.$transaction(async (tx) => {
    await lockMembers(tx, org.id);
    const found = await tx.membership.findFirst({ where: { id: membershipId, organizationId: org.id } });
    if (!found) throw new UserError("Diese Person ist nicht mehr im Team.", "This person is no longer in the team.");
    if (found.role === "OWNER" && me.role !== "OWNER") throw new UserError("Nur Inhaber können Inhaber entfernen.", "Only owners can remove owners.");
    if (found.role === "OWNER" && (await ownerCount(tx, org.id)) <= 1) {
      throw new UserError("Die Organisation braucht mindestens einen Inhaber. Gib die Rolle zuerst weiter.", "The organisation needs at least one owner. Pass on the role first.");
    }
    // Aus allen Meeting-Typen dieser Organisation austragen
    await tx.eventTypeHost.deleteMany({ where: { userId: found.userId, eventType: { organizationId: org.id } } });
    return tx.membership.delete({ where: { id: found.id } });
  });
  const own = target.userId === me.userId;
  await note(org.id, { id: me.userId }, { area: "team", text: own ? both("hat das Team verlassen", "left the team") : both("hat {0} aus dem Team entfernt", "removed {0} from the team"), people: own ? [] : [target.userId] });
  revalidatePath("/dashboard/team");
  if (own) redirect("/dashboard");
  return both("Mitglied entfernt", "Member removed");
});

export async function switchOrganization(orgId: string) {
  const { user } = await requireMember();
  const m = await db.membership.findUnique({
    where: { userId_organizationId: { userId: user.id, organizationId: String(orgId) } },
  });
  if (!m) throw new UserError("Du gehörst nicht zu dieser Organisation.", "You are not a member of this organisation.");
  (await cookies()).set(currentOrgCookie(orgId));
  redirect("/dashboard");
}

const OrgSettings = z.object({
  name: nameSchema,
  companyName: z.string().trim().pipe(z.union([z.literal(""), nameSchema])).optional(),
  slug: z.string().trim().min(2).max(40),
});

export const updateOrganization = formAction(async (formData: FormData) => {
  const { org, user } = await requireManager();
  const data = OrgSettings.parse(Object.fromEntries(formData));
  // Fehlt das Feld, war die Seite noch von vor einem Update offen
  const companyName = data.companyName === undefined ? org.companyName : data.companyName || null;
  let slug = slugify(data.slug);
  if (slug !== org.slug) slug = await uniqueOrgSlug(slug, org.id);
  await db.organization.update({
    where: { id: org.id },
    data: { name: data.name, companyName, ...renamed(org, slug) },
  });
  if (data.name !== org.name) await note(org.id, user, { area: "einstellungen", text: both(`hat die Organisation umbenannt: „${data.name}“ statt „${org.name}“`, `renamed the organisation: “${data.name}” instead of “${org.name}”`) });
  if (companyName !== org.companyName) await note(org.id, user, { area: "einstellungen", text: companyName ? both(`hat den Firmennamen im Betreff von Terminen geändert: „${companyName}“`, `changed the company name in the subject of appointments: “${companyName}”`) : both("hat den Firmennamen im Betreff von Terminen entfernt", "removed the company name from the subject of appointments") });
  if (slug !== org.slug) await note(org.id, user, { area: "einstellungen", text: both(`hat die Adresse der Buchungsseite geändert: /${slug} statt /${org.slug}`, `changed the address of the booking page: /${slug} instead of /${org.slug}`) });
  revalidatePath("/dashboard", "layout");
});

/** Eigene neue Organisation anlegen (z.B. zweite Firma oder nach Austritt). */
export const createOrganization = formAction(async (formData: FormData) => {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const name = nameSchema.parse(formData.get("name"));
  if (!maySignUp(await db.user.findUniqueOrThrow({ where: { id: session.user.id } }))) throw new UserError("Neue Organisationen legt auf diesem Server nur der Betreiber an.", "On this server, only the operator can create new organisations.");
  if (!take("organization", session.user.id).ok) throw new UserError("Heute sind keine weiteren Organisationen möglich.", "No more organisations can be created today.");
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
