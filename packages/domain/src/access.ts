export const studioRoles = ["owner", "admin", "production", "finance", "technical", "viewer"] as const;
export type StudioRole = (typeof studioRoles)[number];

export type StudioAction = "manage_studio" | "manage_team" | "manage_finances" | "edit_catalog" | "manage_events" | "manage_riders" | "read";

const roleActions: Record<StudioRole, readonly StudioAction[]> = {
  owner: ["manage_studio", "manage_team", "manage_finances", "edit_catalog", "manage_events", "manage_riders", "read"],
  admin: ["manage_studio", "manage_team", "manage_finances", "edit_catalog", "manage_events", "manage_riders", "read"],
  production: ["edit_catalog", "manage_events", "manage_riders", "read"],
  finance: ["manage_finances", "read"],
  technical: ["manage_riders", "read"],
  viewer: ["read"],
};

export function can(role: StudioRole, action: StudioAction): boolean {
  return roleActions[role].includes(action);
}

export const roleLabels: Record<StudioRole, string> = {
  owner: "Propietario",
  admin: "Administrador",
  production: "Producción",
  finance: "Finanzas",
  technical: "Técnico",
  viewer: "Consulta",
};
