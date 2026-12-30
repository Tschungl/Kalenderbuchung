import { appUrl } from "@/lib/appUrl";
import { db } from "@/lib/db";
import { enqueue, runSoon, type NewJob } from "@/lib/jobs";
import { formatDateTime } from "@/lib/mail";
import { forTeam, renderMail } from "@/lib/mailLayout";
import { hello } from "@/lib/personalMail";
import { teamTexts } from "@/lib/texts/team";

/** So viele Tage vor dem Ende kommt die Mail. Genug Zeit, um in einem anderen Programm den neuen Schlüssel einzutragen. */
const WARN_DAYS = 7;

const findDue = (organizationId?: string) =>
  db.apiKey.findMany({
    where: { organizationId, expiryMailedAt: null, expiresAt: { lt: new Date(Date.now() + WARN_DAYS * 86_400_000) } },
    include: { organization: { include: { memberships: { select: { role: true, userId: true, user: { select: { name: true, email: true, timeZone: true, language: true } } } } } } },
  });
type Due = Awaited<ReturnType<typeof findDue>>[number];

/** Sagt einmal Bescheid, bevor ein API-Schlüssel abläuft. Sonst bliebe ein anderes Programm ohne Vorwarnung stehen. */
export async function warnAboutKeys(organizationId?: string) {
  for (const key of await findDue(organizationId)) {
    // Vermerk und Mails entstehen zusammen oder gar nicht. Klappt es bei einem Schlüssel nicht, ist er beim nächsten Mal wieder dran.
    await db
      .$transaction(async (client) => {
        const { count } = await client.apiKey.updateMany({ where: { id: key.id, expiryMailedAt: null }, data: { expiryMailedAt: new Date() } });
        return count ? enqueue(client, key.organizationId, mails(key)) : [];
      })
      .then(runSoon)
      .catch((err) => console.error("[hintergrund] Mail zum Ablauf eines API-Schlüssels nicht erstellt", err));
  }
}

/** An alle Inhaber und an die Person, die den Schlüssel angelegt hat, solange sie noch zum Team gehört */
function mails({ name, expiresAt, lastUsedAt, createdById, organization }: Due): NewJob[] {
  const over = expiresAt! <= new Date();
  return organization.memberships.flatMap(({ role, userId, user }) => {
    if (!user.email || (role !== "OWNER" && userId !== createdById)) return [];
    const t = teamTexts(user.language);
    const until = formatDateTime(expiresAt!, user.timeZone, t.locale);
    const mail = renderMail(
      {
        lang: t.lang,
        subject: over ? t(`Der API-Schlüssel „${name}“ ist abgelaufen`, `The API key “${name}” has expired`) : t(`Der API-Schlüssel „${name}“ läuft bald ab`, `The API key “${name}” expires soon`),
        title: over ? t("Ein API-Schlüssel ist abgelaufen", "An API key has expired") : t("Ein API-Schlüssel läuft bald ab", "An API key expires soon"),
        greeting: hello(user, t),
        paragraphs: [
          over ? t(`der API-Schlüssel „${name}“ gilt seit ${until} nicht mehr.`, `The API key “${name}” has been invalid since ${until}.`) : t(`der API-Schlüssel „${name}“ gilt nur noch bis ${until}. Danach hat das Programm, das ihn benutzt, keinen Zugriff mehr.`, `The API key “${name}” is only valid until ${until}. After that, the program using it will no longer have access.`),
          t("Brauchst du ihn weiter? Dann leg einen neuen an, trag ihn in dem anderen Programm ein und widerrufe den alten.", "Do you still need it? Then create a new one, enter it in the other program and revoke the old one."),
        ],
        facts: [{ label: t("Zuletzt genutzt", "Last used"), value: lastUsedAt ? formatDateTime(lastUsedAt, user.timeZone, t.locale) : t("noch nie", "never") }],
        action: { label: t("Schlüssel ansehen", "View key"), href: `${appUrl()}/dashboard/integrationen#schluessel` },
      },
      forTeam(organization),
    );
    return [{ kind: "mail" as const, payload: { ...mail, to: user.email } }];
  });
}
