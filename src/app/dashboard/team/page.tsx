import Link from "next/link";
import { RoleSelect } from "@/components/dashboard/RoleSelect";
import { Avatar } from "@/components/ui/Avatar";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { CopyButton } from "@/components/ui/CopyButton";
import { EmailSubmitButton } from "@/components/ui/EmailSubmitButton";
import { Icon } from "@/components/ui/Icon";
import { Menu } from "@/components/ui/Menu";
import { Select } from "@/components/ui/Select";
import { WarmLink } from "@/components/ui/WarmLink";
import { absencePath } from "@/lib/absencePlan";
import { appUrl } from "@/lib/appUrl";
import { CONNECTION, PROVIDER_LABEL, connectionOf } from "@/lib/calendarAccounts";
import { addDays } from "@/lib/calendarGrid";
import { nowMs } from "@/lib/clock";
import { upcomingByPerson } from "@/lib/closing";
import { db } from "@/lib/db";
import { ROLE_LABEL } from "@/lib/roles";
import { canManage, requireMember } from "@/lib/session";
import { getT, pageTitle } from "@/lib/teamLanguage";
import { both } from "@/lib/texts/team";
import { dayInZone } from "@/lib/zone";
import { inviteMember, removeMember, revokeInvitation } from "./actions";

export const generateMetadata = pageTitle("Team", "Team");

const CALENDAR_STATE = { missing: both("Kalender nicht verbunden", "Calendar not connected"), readonly: both("Kalender nur lesbar", "Calendar is read-only"), broken: both("Kalender nicht lesbar", "Calendar can’t be read") };

export default async function TeamPage() {
  const t = await getT();
  const { org, user, membership: me } = await requireMember();
  const manager = canManage(me.role);
  const today = dayInZone(nowMs(), user.timeZone);
  const [members, upcoming, invitations] = await Promise.all([
    db.membership.findMany({
      where: { organizationId: org.id },
      include: {
        user: {
          select: {
            name: true,
            email: true,
            ...CONNECTION,
            hostOf: { where: { eventType: { organizationId: org.id } }, select: { id: true } },
          },
        },
      },
      orderBy: { createdAt: "asc" },
    }),
    upcomingByPerson(org.id),
    manager
      ? db.invitation.findMany({
          where: { organizationId: org.id, acceptedAt: null, expiresAt: { gt: new Date() } },
          orderBy: { createdAt: "desc" },
        })
      : Promise.resolve([]),
  ]);

  return (
    <div className="space-y-8">
      <h1 className="page-title">{t("Team", "Team")}</h1>

      {manager && (
        <ActionForm action={inviteMember} resetOnSuccess className="card space-y-3">
          <h2 className="section-title">{t("Jemanden einladen", "Invite someone")}</h2>
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-56 flex-1">
              <label className="label" htmlFor="email">{t("E-Mail", "Email")}</label>
              <input className="input" id="email" name="email" type="email" autoComplete="off" placeholder={t("name@firma.de", "name@company.com")} required />
            </div>
            <div>
              <label className="label" htmlFor="role">{t("Rolle", "Role")}</label>
              <Select className="w-36" id="role" name="role" defaultValue="MEMBER">
                <option value="MEMBER">{t(ROLE_LABEL.MEMBER)}</option>
                <option value="ADMIN">{t(ROLE_LABEL.ADMIN)}</option>
                {me.role === "OWNER" && <option value="OWNER">{t(ROLE_LABEL.OWNER)}</option>}
              </Select>
            </div>
            <EmailSubmitButton busy={t("Wird verschickt…", "Sending…")}>{t("Einladung senden", "Send invitation")}</EmailSubmitButton>
          </div>
          <p className="hint">
            {t("Mitglieder nehmen Termine an und pflegen ihre Verfügbarkeit. Admins verwalten zusätzlich Meeting-Typen, Team und Einstellungen.", "Members take appointments and manage their own availability. Admins also manage meeting types, the team and settings.")}
          </p>
        </ActionForm>
      )}

      <ul className="card divide-y divide-line p-0">
        {members.map((m) => {
          const name = m.user.name ?? m.user.email ?? t("Ohne Namen", "No name");
          const calendar = connectionOf(m.user);
          const self = m.id === me.id;
          // Inhaber dürfen nur von Inhabern geändert werden
          const editable = manager && (m.role !== "OWNER" || me.role === "OWNER");
          const events = m.user.hostOf.length;
          const bookings = upcoming.get(m.userId) ?? 0;
          const count = bookings === 1 ? t("1 kommender Termin", "1 upcoming appointment") : t(`${bookings} kommende Termine`, `${bookings} upcoming appointments`);
          return (
            <li key={m.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4">
              <Avatar name={name} className="h-10 w-10 text-sm" />
              <div className="min-w-0 flex-1 basis-48">
                <p className="font-semibold [overflow-wrap:anywhere]">{name}{self && <span className="font-normal text-muted">{t(" (du)", " (you)")}</span>}</p>
                <p className="text-sm text-muted [overflow-wrap:anywhere]">{m.user.email}</p>
                <p className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted">
                  {calendar.state === "ok" ? (
                    calendar.providers.map((p) => <span key={p} className="badge bg-good-wash text-good">{t(PROVIDER_LABEL[p])}</span>)
                  ) : (
                    <span className="badge bg-warn-wash text-warn">{t(CALENDAR_STATE[calendar.state])}</span>
                  )}
                  {events === 1 ? t("1 Meeting-Typ", "1 meeting type") : t(`${events} Meeting-Typen`, `${events} meeting types`)}
                  {bookings > 0 && (manager ? <WarmLink href={`/dashboard/bookings?host=${m.userId}`} className="link">{count}</WarmLink> : <span>{count}</span>)}
                </p>
                {calendar.state !== "ok" && self && (
                  <Link href="/dashboard/availability#kalender" className="link mt-1.5 inline-block text-xs">{t("Kalender prüfen", "Check calendar")}</Link>
                )}
              </div>
              <div className="flex items-center gap-1 max-sm:w-full max-sm:pl-14">
                {editable ? (
                  <RoleSelect membershipId={m.id} name={name} role={m.role} mayGrantOwner={me.role === "OWNER"} />
                ) : (
                  <span className="px-2 text-sm text-muted">{t(ROLE_LABEL[m.role])}</span>
                )}
                {(self || manager) && (
                  <Menu label={t(`Weitere Aktionen für ${name}`, `More actions for ${name}`)}>
                    <Link href={absencePath(m.userId)} className="menu-item">
                      <Icon name="calendar" className="h-4.5 w-4.5" />
                      {t("Urlaub oder Krankheit", "Holiday or sick leave")}
                    </Link>
                    {(self || editable) && (
                      <ConfirmButton
                        action={removeMember.bind(null, m.id)}
                        label={self ? t("Team verlassen", "Leave team") : t("Aus dem Team entfernen", "Remove from team")}
                        icon={self ? "exit" : "trash"}
                        className="menu-item text-bad"
                        title={self ? t(`${org.name} verlassen?`, `Leave ${org.name}?`) : t(`${name} entfernen?`, `Remove ${name}?`)}
                        text={t(`${self ? "Du verlierst den Zugang und wirst" : "Die Person verliert den Zugang und wird"} aus allen Meeting-Typen dieser Organisation ausgetragen. ${
                          bookings ? `${count} ${bookings === 1 ? "bleibt" : "bleiben"} ${self ? "bei dir" : `bei ${name}`}.` : "Vergangene Termine bleiben in der Übersicht."
                        }`, `${self ? "You will lose access and be" : "This person will lose access and be"} removed from all meeting types of this organisation. ${bookings ? `${count} will stay with ${self ? "you" : name}.` : "Past appointments remain in the overview."}`)}
                        confirmLabel={self ? t("Team verlassen", "Leave team") : t("Entfernen", "Remove")}
                      >
                        {bookings > 0 && members.length > 1 && (
                          // Wer geht, ist danach ohnehin nicht mehr buchbar
                          <p className="mt-3 text-sm font-normal">
                            <Link href={`${absencePath(m.userId, { from: today, to: addDays(today, 365) })}&sperren=nein`} className="link">{t("Vorher im Team übergeben", "Hand over within the team first")}</Link>
                          </p>
                        )}
                      </ConfirmButton>
                    )}
                  </Menu>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {invitations.length > 0 && (
        <section className="space-y-3">
          <h2 className="section-title">{t("Offene Einladungen", "Pending invitations")}</h2>
          <ul className="card divide-y divide-line p-0">
            {invitations.map((inv) => (
              <li key={inv.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 text-sm">
                <div className="min-w-0 flex-1 basis-48">
                  <p className="font-medium [overflow-wrap:anywhere]">{inv.email}</p>
                  <p className="text-muted">{t(ROLE_LABEL[inv.role])}{t(", gültig bis ", ", valid until ")}{inv.expiresAt.toLocaleDateString(t.locale, { timeZone: user.timeZone })}</p>
                </div>
                <CopyButton value={`${appUrl()}/invite/${inv.token}`} label={t("Link kopieren", "Copy link")} />
                <ActionForm action={revokeInvitation.bind(null, inv.id)}>
                  <SubmitButton className="btn-secondary btn-sm">{t("Zurückziehen", "Withdraw")}</SubmitButton>
                </ActionForm>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
