import "server-only";

import { createClient } from "./supabase/server";

function getAllowedPlatformAdminUserIds(): string[] {
  return (process.env.PLATFORM_ADMIN_USER_IDS ?? "")
    .split(",")
    .map((id) => id.trim().toLowerCase())
    .filter(Boolean);
}

export function isPlatformAdminConfigured(): boolean {
  return getAllowedPlatformAdminUserIds().length > 0;
}

export function isPlatformAdminUserId(userId: string): boolean {
  return getAllowedPlatformAdminUserIds().includes(userId.toLowerCase());
}

export async function getPlatformAdminSession() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  return {
    user,
    error,
    isPlatformAdmin: Boolean(user && isPlatformAdminUserId(user.id)),
  };
}
