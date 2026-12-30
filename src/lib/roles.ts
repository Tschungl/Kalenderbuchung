import type { Role } from "@prisma/client";
import { both, type Both } from "@/lib/texts/team";

export const ROLE_LABEL: Record<Role, Both> = { MEMBER: both("Mitglied", "Member"), ADMIN: both("Admin", "Admin"), OWNER: both("Inhaber", "Owner") };
