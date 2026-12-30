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
import { dayInZone } from "@/lib/zone";
import { inviteMember, removeMember, revokeInvitation } from "./actions";

export const metadata = { title: "Team" };

const CALENDAR_STATE = { missing: "Kalender nicht verbunden", readonly: "Kalender nur lesbar", broken: "Kalender nicht lesbar" };

export default async function TeamPage() {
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
      <h1 className="page-title">Team</h1>

      {manager && (
        <ActionForm action={inviteMember} resetOnSuccess className="card space-y-3">
          <h2 className="section-title">Jemanden einladen</h2>
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-56 flex-1">
              <label className="label" htmlFor="email">E-Mail</label>
              <input className="input" id="email" name="email" type="email" autoComplete="off" placeholder="name@firma.de" required />
            </div>
            <div>
              <label className="label" htmlFor="role">Rolle</label>
              <Select className="w-36" id="role" name="role" defaultValue="MEMBER">
                <option value="MEMBER">{ROLE_LABEL.MEMBER}</option>
                <option value="ADMIN">{ROLE_LABEL.ADMIN}</option>
                {me.role === "OWNER" && <option value="OWNER">{ROLE_LABEL.OWNER}</option>}
              </Select>
            </div>
            <EmailSubmitButton busy="Wird verschickt…">Einladung senden</EmailSubmitButton>
          </div>
          <p className="hint">
            Mitglieder nehmen Termine an und pflegen ihre Verfügbarkeit. Admins verwalten zusätzlich Meeting-Typen, Team und Einstellungen.
          </p>
        </ActionForm>
      )}

      <ul className="card divide-y divide-line p-0">
        {members.map((m) => {
          const name = m.user.name ?? m.user.email ?? "Ohne Namen";
          const calendar = connectionOf(m.user);
          const self = m.id === me.id;
          // Inhaber dürfen nur von Inhabern geändert werden
          const editable = manager && (m.role !== "OWNER" || me.role === "OWNER");
          const events = m.user.hostOf.length;
          const bookings = upcoming.get(m.userId) ?? 0;
          const count = bookings === 1 ? "1 kommender Termin" : `${bookings} kommende Termine`;
          return (
            <li key={m.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4">
              <Avatar name={name} className="h-10 w-10 text-sm" />
              <div className="min-w-0 flex-1 basis-48">
                <p className="font-semibold [overflow-wrap:anywhere]">{name}{self && <span className="font-normal text-muted"> (du)</span>}</p>
                <p className="text-sm text-muted [overflow-wrap:anywhere]">{m.user.email}</p>
                <p className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted">
                  {calendar.state === "ok" ? (
                    calendar.providers.map((p) => <span key={p} className="badge bg-good-wash text-good">{PROVIDER_LABEL[p]}</span>)
                  ) : (
                    <span className="badge bg-warn-wash text-warn">{CALENDAR_STATE[calendar.state]}</span>
                  )}
                  {events === 1 ? "1 Meeting-Typ" : `${events} Meeting-Typen`}
                  {bookings > 0 && (manager ? <WarmLink href={`/dashboard/bookings?host=${m.userId}`} className="link">{count}</WarmLink> : <span>{count}</span>)}
                </p>
                {calendar.state !== "ok" && self && (
                  <Link href="/dashboard/availability#kalender" className="link mt-1.5 inline-block text-xs">Kalender prüfen</Link>
                )}
              </div>
              <div className="flex items-center gap-1 max-sm:w-full max-sm:pl-14">
                {editable ? (
                  <RoleSelect membershipId={m.id} name={name} role={m.role} mayGrantOwner={me.role === "OWNER"} />
                ) : (
                  <span className="px-2 text-sm text-muted">{ROLE_LABEL[m.role]}</span>
                )}
                {(self || manager) && (
                  <Menu label={`Weitere Aktionen für ${name}`}>
                    <Link href={absencePath(m.userId)} className="menu-item">
                      <Icon name="calendar" className="h-4.5 w-4.5" />
                      Urlaub oder Krankheit
                    </Link>
                    {(self || editable) && (
                      <ConfirmButton
                        action={removeMember.bind(null, m.id)}
                        label={self ? "Team verlassen" : "Aus dem Team entfernen"}
                        icon={self ? "exit" : "trash"}
                        className="menu-item text-bad"
                        title={self ? `${org.name} verlassen?` : `${name} entfernen?`}
                        text={`${self ? "Du verlierst den Zugang und wirst" : "Die Person verliert den Zugang und wird"} aus allen Meeting-Typen dieser Organisation ausgetragen. ${
                          bookings ? `${count} ${bookings === 1 ? "bleibt" : "bleiben"} ${self ? "bei dir" : `bei ${name}`}.` : "Vergangene Termine bleiben in der Übersicht."
                        }`}
                        confirmLabel={self ? "Team verlassen" : "Entfernen"}
                      >
                        {bookings > 0 && members.length > 1 && (
                          // Wer geht, ist danach ohnehin nicht mehr buchbar
                          <p className="mt-3 text-sm font-normal">
                            <Link href={`${absencePath(m.userId, { from: today, to: addDays(today, 365) })}&sperren=nein`} className="link">Vorher im Team übergeben</Link>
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
          <h2 className="section-title">Offene Einladungen</h2>
          <ul className="card divide-y divide-line p-0">
            {invitations.map((inv) => (
              <li key={inv.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 text-sm">
                <div className="min-w-0 flex-1 basis-48">
                  <p className="font-medium [overflow-wrap:anywhere]">{inv.email}</p>
                  <p className="text-muted">{ROLE_LABEL[inv.role]}, gültig bis {inv.expiresAt.toLocaleDateString("de-DE")}</p>
                </div>
                <CopyButton value={`${appUrl()}/invite/${inv.token}`} label="Link kopieren" />
                <ActionForm action={revokeInvitation.bind(null, inv.id)}>
                  <SubmitButton className="btn-secondary btn-sm">Zurückziehen</SubmitButton>
                </ActionForm>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
