import { db } from "@/lib/db";
import { enqueueAndRun } from "@/lib/jobs";
import { renderMail, type MailContent } from "@/lib/mailLayout";

/** Schreibt jemandem aus dem Team, was nur diese Person selbst beheben kann, zum Beispiel eine getrennte Verbindung. */
export async function writePerson(userId: string, content: Omit<MailContent, "greeting">) {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { name: true, email: true, memberships: { select: { organizationId: true }, orderBy: { createdAt: "asc" }, take: 1 } },
  });
  const organizationId = user?.memberships[0]?.organizationId;
  if (!user?.email || !organizationId) return;
  const mail = renderMail({ ...content, greeting: user.name ? `Hallo ${user.name},` : "Hallo," });
  await enqueueAndRun(organizationId, [{ kind: "mail", payload: { to: user.email, ...mail } }]);
}
