import type { Role } from "@prisma/client";

export const ROLE_LABEL: Record<Role, string> = { MEMBER: "Mitglied", ADMIN: "Admin", OWNER: "Inhaber" };
