import "server-only";

import { NextResponse } from "next/server";
import { createAdminClient } from "./supabase/admin";
import { getPlatformAdminSession } from "./platform-admin";

export async function getPlatformAdminApiContext() {
  const { user, error, isPlatformAdmin } = await getPlatformAdminSession();
  if (error || !user) {
    return {
      response: NextResponse.json({ error: "Inicia sesión para continuar." }, { status: 401 }),
    } as const;
  }
  if (!isPlatformAdmin) {
    return {
      response: NextResponse.json({ error: "Esta cuenta no tiene acceso de plataforma." }, { status: 403 }),
    } as const;
  }
  return { user, supabase: createAdminClient() } as const;
}
