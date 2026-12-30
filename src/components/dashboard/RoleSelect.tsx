import { changeRole } from "@/app/dashboard/team/actions";
import { ActionForm } from "@/components/ui/ActionForm";
import { AutoSelect } from "@/components/ui/AutoSelect";
import { ROLE_LABEL } from "@/lib/roles";
import type { Role } from "@prisma/client";
import { getT } from "@/lib/teamLanguage";

/** Speichert die neue Rolle direkt beim Auswählen */
export async function RoleSelect({ membershipId, name, role, mayGrantOwner }: { membershipId: string; name: string; role: Role; mayGrantOwner: boolean }) {
  const t = await getT();
  return (
    <ActionForm action={changeRole.bind(null, membershipId)} className="flex flex-col items-end gap-1">
      <AutoSelect className="w-36" aria-label={t(`Rolle von ${name}`, `Role of ${name}`)} name="role" defaultValue={role}>
        <option value="MEMBER">{t(ROLE_LABEL.MEMBER)}</option>
        <option value="ADMIN">{t(ROLE_LABEL.ADMIN)}</option>
        {mayGrantOwner && <option value="OWNER">{t(ROLE_LABEL.OWNER)}</option>}
      </AutoSelect>
    </ActionForm>
  );
}
