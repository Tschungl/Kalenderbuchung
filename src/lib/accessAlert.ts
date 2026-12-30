import type { Role } from "@prisma/client";
import { appUrl } from "@/lib/appUrl";
import { db } from "@/lib/db";
import { enqueueAndRun } from "@/lib/jobs";
import { forTeam, renderMail, type MailBrand } from "@/lib/mailLayout";
import { ROLE_LABEL } from "@/lib/roles";

/**
 * Zugänge für fremde Programme und Personen mit mehr Rechten sind das Erste, was jemand mit einem gestohlenen Konto anlegt.
 * Deshalb erfahren es alle Inhaber per Mail und auch die Person, deren Konto es war.
 */

type Person = { id: string; name: string | null; email: string | null };
type Alert = {
  title: string;
  /** Was passiert ist, als Satz ohne „Anna hat“ davor */
  text: string;
  /** Wo es im Dashboard steht */
  page: { label: string; path: string };
  /** Wie es sich zurücknehmen lässt, z.B. „lösche den Schlüssel“ */
  undo: string;
};

export async function alertOwners(org: MailBrand & { id: string }, by: Person, { title, text, page, undo }: Alert) {
  const owners = await db.user.findMany({ where: { id: { not: by.id }, memberships: { some: { organizationId: org.id, role: "OWNER" } } }, select: { id: true, name: true, email: true } });
  const jobs = [by, ...owners].flatMap(({ id, name, email }) => {
    if (!email) return [];
    const own = id === by.id;
    const mail = renderMail(
      {
        subject: `${title} bei ${org.name}`,
        title,
        greeting: name ? `Hallo ${name},` : "Hallo,",
        paragraphs: [`${own ? "du hast" : `${by.name ?? by.email} hat`} ${text}`],
        action: { label: page.label, href: `${appUrl()}${page.path}` },
        note: own ? `Warst du das nicht? Dann melde unter „Mein Konto“ alle anderen Geräte ab und ${undo}.` : `Kommt dir das merkwürdig vor? Dann frag nach und ${undo}.`,
      },
      forTeam(org),
    );
    return [{ kind: "mail" as const, payload: { ...mail, to: email } }];
  });
  await enqueueAndRun(org.id, jobs);
}

/** Wer Inhaber oder Admin wird, darf viel. Bei Mitgliedern genügt der Eintrag im Protokoll. */
export async function alertAboutRole(org: MailBrand & { id: string }, by: Person, { role, text, undo }: { role: Role; text: string; undo: string }) {
  if (role === "MEMBER") return;
  const may = role === "OWNER" ? "Inhaber dürfen alles, auch die Organisation löschen." : "Admins sehen alle Termine und Kunden und dürfen fast alles ändern.";
  await alertOwners(org, by, { title: `Neuer ${ROLE_LABEL[role]}`, text: `${text}. ${may}`, page: { label: "Team ansehen", path: "/dashboard/team" }, undo });
}
