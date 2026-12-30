import { changeRole } from "@/app/dashboard/team/actions";
import { ActionForm } from "@/components/ui/ActionForm";
import { AutoSelect } from "@/components/ui/AutoSelect";
import { ROLE_LABEL } from "@/lib/roles";
import type { Role } from "@prisma/client";

/** Speichert die neue Rolle direkt beim Auswählen */
export function RoleSelect({ membershipId, name, role, mayGrantOwner }: { membershipId: string; name: string; role: Role; mayGrantOwner: boolean }) {
  return (
    <ActionForm action={changeRole.bind(null, membershipId)} className="flex flex-col items-end gap-1">
      <AutoSelect className="w-36" aria-label={`Rolle von ${name}`} name="role" defaultValue={role}>
        <option value="MEMBER">{ROLE_LABEL.MEMBER}</option>
        <option value="ADMIN">{ROLE_LABEL.ADMIN}</option>
        {mayGrantOwner && <option value="OWNER">{ROLE_LABEL.OWNER}</option>}
      </AutoSelect>
    </ActionForm>
  );
}
