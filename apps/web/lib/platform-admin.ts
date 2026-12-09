import "server-only";

import { createClient } from "./supabase/server";

export function isPlatformAdminUserId(userId: string): boolean {
  const allowedUserIds = process.env.PLATFORM_ADMIN_USER_IDS
    ?.split(",")
    .map((id) => id.trim().toLowerCase())
    .filter(Boolean);
  return Boolean(allowedUserIds?.includes(userId.toLowerCase()));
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
