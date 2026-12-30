import { forgetAddress } from "@/lib/activity";
import { hostedBy } from "@/lib/bookingFilter";
import { OPEN_STATUS } from "@/lib/bookingStatus";
import { db } from "@/lib/db";
import { UserError } from "@/lib/formAction";
import { revokeGoogleAccess } from "@/lib/google";
import { countAppointments } from "@/lib/group";
import { lockMembers, ownerCount } from "@/lib/members";
import { teamTexts } from "@/lib/texts/team";
import { disconnectZoom } from "@/lib/zoom";

/** Organisation oder Zugang endgültig löschen. */

/** Löscht die Organisation mit allem, was daran hängt. Einträge in den Kalendern der Gastgeber bleiben stehen. */
export async function deleteOrganization(id: string) {
  // Nacharbeiten hängen nicht fest an der Organisation
  await db.$transaction([db.job.deleteMany({ where: { organizationId: id } }), db.organization.delete({ where: { id } })]);
}

const upcomingOf = (organizationId: string) => ({ organizationId, status: { in: OPEN_STATUS }, endTime: { gt: new Date() } });
export const countUpcoming = (organizationId: string) => countAppointments(upcomingOf(organizationId));

/** Wie viele kommende Termine jede Person hat, auch solche, bei denen sie nur mit dabei ist */
export async function upcomingByPerson(organizationId: string): Promise<Map<string, number>> {
  const people = await db.$queryRaw<{ id: string; count: number }[]>`
    SELECT person AS id, count(DISTINCT coalesce("groupId", "id"))::int AS count FROM "Booking", unnest("coHostIds" || "hostId") AS person
    WHERE "organizationId" = ${organizationId} AND "status" IN ('PENDING', 'CONFIRMED') AND "endTime" > ${new Date()}
    GROUP BY person`;
  return new Map(people.map((p) => [p.id, p.count]));
}

/** Organisationen, die mit dem Zugang verschwinden, weil sonst niemand mehr im Team wäre */
export async function soleMemberships(userId: string) {
  const memberships = await db.membership.findMany({
    where: { userId },
    select: { role: true, organization: { select: { id: true, name: true, language: true, _count: { select: { memberships: true } } } } },
    orderBy: { createdAt: "asc" },
  });
  const orgs = memberships.map(({ role, organization: { _count, ...org } }) => ({ ...org, role, alone: _count.memberships === 1 }));
  return { alone: orgs.filter((o) => o.alone), shared: orgs.filter((o) => !o.alone) };
}

/**
 * Löscht den Zugang einer Person. Vergangene Termine in anderen Organisationen bleiben dort für Übersicht und
 * Statistik erhalten, aber ohne Namen und Adresse der Person.
 */
export async function deleteAccount(userId: string) {
  const { alone, shared } = await soleMemberships(userId);
  const accounts = await db.account.findMany({ where: { userId } });
  await db.$transaction(async (tx) => {
    for (const org of shared) {
      await lockMembers(tx, org.id);
      if (org.role === "OWNER" && (await ownerCount(tx, org.id)) <= 1) {
        throw new UserError(`${org.name} braucht mindestens einen Inhaber. Gib die Rolle dort zuerst weiter oder lösche die Organisation.`, `${org.name} needs at least one owner. Pass on the role there first or delete the organisation.`);
      }
      const upcoming = await countAppointments({ ...upcomingOf(org.id), ...hostedBy(userId) }, tx);
      if (upcoming) {
        throw new UserError(`Bei ${org.name} ${upcoming === 1 ? "steht noch ein Termin" : `stehen noch ${upcoming} Termine`} mit dir an. Bitte zuerst im Team übergeben, absagen oder abwarten.`, `${upcoming === 1 ? "One appointment" : `${upcoming} appointments`} with you at ${org.name} ${upcoming === 1 ? "is" : "are"} still to come. Please hand over within the team, cancel or wait first.`);
      }
    }
    await tx.eventTypeHost.deleteMany({ where: { userId } });
    await tx.membership.deleteMany({ where: { userId, organizationId: { in: shared.map((o) => o.id) } } });
    const { email } = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } });
    if (email) await forgetAddress(tx, email);
  });
  for (const org of alone) await deleteOrganization(org.id);
  // Zugriffe bei Google und Zoom zurückgeben. Klappt das nicht, sind die Zugangsdaten hier trotzdem weg.
  await Promise.allSettled([...accounts.filter((a) => a.provider === "google").map((a) => revokeGoogleAccess(a)), disconnectZoom(userId)]);

  if (await db.booking.count({ where: { hostId: userId } })) {
    // Der Name steht für alle an den alten Terminen, deshalb zählt hier die Sprache der Organisation
    const formerMember = teamTexts(shared.every((o) => o.language === "EN") ? "EN" : "DE")("Ehemaliges Mitglied", "Former member");
    await db.$transaction([
      db.account.deleteMany({ where: { userId } }),
      db.session.deleteMany({ where: { userId } }),
      db.schedule.deleteMany({ where: { userId } }),
      db.zoomConnection.deleteMany({ where: { userId } }),
      db.user.update({ where: { id: userId }, data: { name: formerMember, email: null, emailVerified: null, image: null, targetAccountId: null, targetCalendarId: "primary" } }),
    ]);
  } else {
    await db.user.delete({ where: { id: userId } });
  }
}
