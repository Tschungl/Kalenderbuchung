import { db } from "@/lib/db";
import { enqueueAndRun } from "@/lib/jobs";
import { renderMail, type MailContent } from "@/lib/mailLayout";
import { teamTexts, type T } from "@/lib/texts/team";

/** Anrede in Mails ans Team */
export const hello = ({ name }: { name: string | null }, t: T) => (name ? t(`Hallo ${name},`, `Hello ${name},`) : t("Hallo,", "Hello,"));

/** Schreibt jemandem aus dem Team, was nur diese Person selbst beheben kann, zum Beispiel eine getrennte Verbindung. */
export async function writePerson(userId: string, content: (t: T) => Omit<MailContent, "greeting">) {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { name: true, email: true, language: true, memberships: { select: { organizationId: true }, orderBy: { createdAt: "asc" }, take: 1 } },
  });
  const organizationId = user?.memberships[0]?.organizationId;
  if (!user?.email || !organizationId) return;
  const t = teamTexts(user.language);
  const mail = renderMail({ lang: t.lang, ...content(t), greeting: hello(user, t) });
  await enqueueAndRun(organizationId, [{ kind: "mail", payload: { to: user.email, ...mail } }]);
}
