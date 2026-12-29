import { connectedCalendar } from "@/lib/calendar";
import { db } from "@/lib/db";

/** Alle Personen einer Organisation für Auswahllisten, mit Hinweis ob ihr Kalender verbunden ist */
export async function loadMembers(organizationId: string) {
  const users = await db.user.findMany({
    where: { memberships: { some: { organizationId } } },
    select: { id: true, name: true, email: true, accounts: { select: { provider: true, refresh_token: true, scope: true } } },
    orderBy: { name: "asc" },
  });
  return users.map((u) => ({ id: u.id, name: u.name ?? u.email ?? "Ohne Namen", calendar: connectedCalendar(u.accounts) !== null }));
}
