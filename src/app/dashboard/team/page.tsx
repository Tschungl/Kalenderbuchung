import { Avatar } from "@/components/ui/Avatar";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { CopyButton } from "@/components/ui/CopyButton";
import { appUrl } from "@/lib/appUrl";
import { db } from "@/lib/db";
import { canManage, requireMember } from "@/lib/session";
import { changeRole, inviteMember, removeMember, revokeInvitation } from "./actions";

const ROLE_LABEL = { OWNER: "Inhaber", ADMIN: "Admin", MEMBER: "Mitglied" } as const;

export const metadata = { title: "Team" };

export default async function TeamPage() {
  const { org, membership: me } = await requireMember();
  const manager = canManage(me.role);
  const [members, invitations] = await Promise.all([
    db.membership.findMany({
      where: { organizationId: org.id },
      include: {
        user: {
          include: {
            accounts: { select: { provider: true, refresh_token: true, scope: true } },
            hostOf: { where: { eventType: { organizationId: org.id } }, select: { id: true } },
          },
        },
      },
      orderBy: { createdAt: "asc" },
    }),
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
        <ActionForm action={inviteMember} resetOnSuccess className="card flex flex-wrap items-end gap-3">
          <div className="min-w-64 flex-1">
            <label className="label" htmlFor="email">Mitglied einladen</label>
            <input className="input" id="email" name="email" type="email" placeholder="name@firma.de" required />
          </div>
          <div>
            <label className="label" htmlFor="role">Rolle</label>
            <select className="input" id="role" name="role" defaultValue="MEMBER">
              <option value="MEMBER">Mitglied</option>
              <option value="ADMIN">Admin</option>
              {me.role === "OWNER" && <option value="OWNER">Inhaber</option>}
            </select>
          </div>
          <SubmitButton busy="Wird verschickt…">Einladung senden</SubmitButton>
        </ActionForm>
      )}

      <div className="card divide-y divide-line p-0">
        {members.map((m) => {
          const cal = m.user.accounts.find(
            (a) => !!a.refresh_token && (a.provider === "google" ? !!a.scope?.includes("calendar") : !!a.scope?.toLowerCase().includes("calendars")),
          );
          const calendarOk = !!cal;
          const self = m.id === me.id;
          // Inhaber dürfen nur von Inhabern geändert werden
          const editable = manager && (m.role !== "OWNER" || me.role === "OWNER");
          return (
            <div key={m.id} className="flex flex-wrap items-center justify-between gap-4 px-6 py-4">
              <Avatar name={m.user.name ?? m.user.email ?? "?"} className="h-10 w-10 text-sm" />
              <div className="min-w-56 flex-1">
                <p className="font-semibold">{m.user.name ?? m.user.email}</p>
                <p className="text-sm text-muted">
                  {m.user.email} · {m.user.hostOf.length} Meeting-Typen ·{" "}
                  {calendarOk ? (
                    <span className="text-good">{cal.provider === "google" ? "Google Kalender" : "Outlook"} verbunden</span>
                  ) : (
                    <span className="text-warn">Kalender nicht verbunden (neu anmelden)</span>
                  )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {editable ? (
                  <ActionForm action={changeRole.bind(null, m.id)} className="flex flex-wrap items-center gap-2">
                    <select className="input w-auto" aria-label={`Rolle von ${m.user.name ?? m.user.email}`} name="role" defaultValue={m.role}>
                      <option value="MEMBER">Mitglied</option>
                      <option value="ADMIN">Admin</option>
                      {me.role === "OWNER" && <option value="OWNER">Inhaber</option>}
                    </select>
                    <SubmitButton className="btn-secondary">Rolle ändern</SubmitButton>
                  </ActionForm>
                ) : (
                  <span className="text-sm text-muted">{ROLE_LABEL[m.role]}</span>
                )}
                {self ? (
                  <ConfirmButton
                    action={removeMember.bind(null, m.id)}
                    label="Team verlassen"
                    className="btn-secondary text-bad"
                    title={`${org.name} verlassen?`}
                    text="Du verlierst den Zugang und wirst aus allen Meeting-Typen dieser Organisation ausgetragen. Schon gebuchte Termine bleiben bestehen."
                    confirmLabel="Team verlassen"
                  />
                ) : (
                  editable && (
                    <ConfirmButton
                      action={removeMember.bind(null, m.id)}
                      label="Entfernen"
                      className="btn-secondary text-bad"
                      title={`${m.user.name ?? m.user.email} entfernen?`}
                      text="Die Person verliert den Zugang und wird aus allen Meeting-Typen dieser Organisation ausgetragen. Schon gebuchte Termine bleiben bestehen."
                      confirmLabel="Mitglied entfernen"
                    />
                  )
                )}
              </div>
            </div>
          );
        })}
      </div>

      {invitations.length > 0 && (
        <div className="space-y-3">
          <h2 className="font-semibold">Offene Einladungen</h2>
          <div className="card divide-y divide-line p-0">
            {invitations.map((inv) => (
              <div key={inv.id} className="flex flex-wrap items-center gap-2 px-6 py-3 text-sm">
                <span className="min-w-56 flex-1">
                  {inv.email} · {ROLE_LABEL[inv.role]} · gültig bis {inv.expiresAt.toLocaleDateString("de-DE")}
                </span>
                <CopyButton value={`${appUrl()}/invite/${inv.token}`} label="Link kopieren" />
                <ActionForm action={revokeInvitation.bind(null, inv.id)}>
                  <SubmitButton className="btn-secondary btn-sm">Zurückziehen</SubmitButton>
                </ActionForm>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
