import { can, studioRoles, type StudioRole } from "@legalmusic/domain/access";

export function canManageFinances(role: string | null | undefined): boolean {
  if (!role || !studioRoles.includes(role as StudioRole)) return false;
  return can(role as StudioRole, "manage_finances");
}
