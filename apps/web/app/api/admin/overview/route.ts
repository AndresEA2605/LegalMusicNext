import { NextResponse } from "next/server";
import { getPlatformAdminApiContext } from "../../../../lib/platform-admin-api";

export const dynamic = "force-dynamic";

export async function GET() {
  const context = await getPlatformAdminApiContext();
  if ("response" in context) return context.response;

  const results = await Promise.all([
    context.supabase.from("user_profiles").select("user_id", { count: "exact", head: true }),
    context.supabase.from("user_profiles").select("user_id", { count: "exact", head: true }).eq("account_type", "collaborator"),
    context.supabase.from("studios").select("id", { count: "exact", head: true }),
    context.supabase.from("studio_memberships").select("id", { count: "exact", head: true }).eq("status", "active"),
    context.supabase.from("studio_memberships").select("id", { count: "exact", head: true }).eq("status", "suspended"),
  ]);
  const failed = results.find((result) => result.error);
  if (failed?.error) {
    console.error("Platform admin overview query failed", failed.error);
    return NextResponse.json({ error: "No se pudo cargar el resumen de la plataforma." }, { status: 500 });
  }

  const [profiles, artists, studios, activeMemberships, suspendedMemberships] = results;
  return NextResponse.json({
    counts: {
      profiles: profiles.count ?? 0,
      artists: artists.count ?? 0,
      studios: studios.count ?? 0,
      activeMemberships: activeMemberships.count ?? 0,
      suspendedMemberships: suspendedMemberships.count ?? 0,
    },
  }, { headers: { "Cache-Control": "private, no-store" } });
}
