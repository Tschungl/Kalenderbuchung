import type { Language, Role } from "@prisma/client";
import { appUrl } from "@/lib/appUrl";
import { db } from "@/lib/db";
import { enqueueAndRun } from "@/lib/jobs";
import { forTeam, renderMail, type MailBrand } from "@/lib/mailLayout";
import { hello } from "@/lib/personalMail";
import { ROLE_LABEL } from "@/lib/roles";
import { both, teamTexts, type Both } from "@/lib/texts/team";

/**
 * Zugänge für fremde Programme und Personen mit mehr Rechten sind das Erste, was jemand mit einem gestohlenen Konto anlegt.
 * Deshalb erfahren es alle Inhaber per Mail und auch die Person, deren Konto es war.
 */

type Person = { id: string; name: string | null; email: string | null; language: Language };
type Alert = {
  title: Both;
  /** Was passiert ist, als Satz ohne „Anna hat“ davor */
  text: Both;
  /** Wo es im Dashboard steht */
  page: { label: Both; path: string };
  /** Wie es sich zurücknehmen lässt, z.B. „lösche den Schlüssel“ */
  undo: Both;
};

export async function alertOwners(org: MailBrand & { id: string }, by: Person, { title, text, page, undo }: Alert) {
  const owners = await db.user.findMany({ where: { id: { not: by.id }, memberships: { some: { organizationId: org.id, role: "OWNER" } } }, select: { id: true, name: true, email: true, language: true } });
  const jobs = [by, ...owners].flatMap(({ id, name, email, language }) => {
    if (!email) return [];
    const t = teamTexts(language);
    const own = id === by.id;
    const who = by.name ?? by.email;
    const mail = renderMail(
      {
        lang: t.lang,
        subject: t(`${title.de} bei ${org.name}`, `${title.en} at ${org.name}`),
        title: t(title),
        greeting: hello({ name }, t),
        paragraphs: [t(`${own ? "du hast" : `${who} hat`} ${text.de}`, `${own ? "You have" : `${who} has`} ${text.en}`)],
        action: { label: t(page.label), href: `${appUrl()}${page.path}` },
        note: own ? t(`Warst du das nicht? Dann melde unter „Mein Konto“ alle anderen Geräte ab und ${undo.de}.`, `Wasn’t this you? Then sign out all other devices under “My account” and ${undo.en}.`) : t(`Kommt dir das merkwürdig vor? Dann frag nach und ${undo.de}.`, `Does this seem strange to you? Then ask about it and ${undo.en}.`),
      },
      forTeam(org),
    );
    return [{ kind: "mail" as const, payload: { ...mail, to: email } }];
  });
  await enqueueAndRun(org.id, jobs);
}

/** Wer Inhaber oder Admin wird, darf viel. Bei Mitgliedern genügt der Eintrag im Protokoll. */
export async function alertAboutRole(org: MailBrand & { id: string }, by: Person, { role, text, undo }: { role: Role; text: Both; undo: Both }) {
  if (role === "MEMBER") return;
  const may = role === "OWNER" ? both("Inhaber dürfen alles, auch die Organisation löschen.", "Owners can do everything, including deleting the organisation.") : both("Admins sehen alle Termine und Kunden und dürfen fast alles ändern.", "Admins see all appointments and customers and can change almost everything.");
  await alertOwners(org, by, { title: both(`Neuer ${ROLE_LABEL[role].de}`, `New ${ROLE_LABEL[role].en.toLowerCase()}`), text: both(`${text.de}. ${may.de}`, `${text.en}. ${may.en}`), page: { label: both("Team ansehen", "View team"), path: "/dashboard/team" }, undo });
}
