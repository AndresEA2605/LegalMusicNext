import { NextRequest, NextResponse } from "next/server";
import { createClient } from "../../../../lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "private, no-store" } });
}

async function getContext(studioId: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: jsonError("No autorizado.", 401) as any };
  const { data: membership } = await supabase.from("studio_memberships")
    .select("role")
    .eq("studio_id", studioId)
    .eq("user_id", user.id)
    .maybeSingle();
  const role = (membership as { role?: string } | null)?.role;
  if (!role || !["owner", "admin"].includes(role)) return { error: jsonError("Solo owner/admin puede configurar integraciones.", 403) as any };
  return { supabase, user, role };
}

export async function GET(request: NextRequest) {
  const studioId = request.nextUrl.searchParams.get("studioId") ?? "";
  if (!studioId) return jsonError("studioId requerido.", 400);
  const ctx = await getContext(studioId);
  if ("error" in ctx) return ctx.error;
  const { data } = await ctx.supabase.from("studio_integrations").select("config, updated_at").eq("studio_id", studioId).eq("provider", "mercadopago").maybeSingle();
  const token = typeof (data as any)?.config?.access_token === "string" ? (data as any).config.access_token : "";
  return NextResponse.json({ configured: Boolean(token), updatedAt: (data as any)?.updated_at ?? null }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: NextRequest) {
  let body: any;
  try { body = await request.json(); } catch { return jsonError("Solicitud inválida.", 400); }
  const studioId = typeof body?.studioId === "string" ? body.studioId : "";
  const accessToken = typeof body?.accessToken === "string" ? body.accessToken.trim() : "";
  if (!studioId) return jsonError("studioId requerido.", 400);
  const ctx = await getContext(studioId);
  if ("error" in ctx) return ctx.error;

  if (!accessToken) {
    const { error } = await ctx.supabase.from("studio_integrations").delete().eq("studio_id", studioId).eq("provider", "mercadopago");
    if (error) {
      console.error("No se pudo quitar la integración de Mercado Pago.", error);
      return jsonError("No se pudo quitar la integración.", 400);
    }
    return NextResponse.json({ configured: false }, { headers: { "Cache-Control": "private, no-store" } });
  }

  if (accessToken.length < 20) return jsonError("El Access Token no parece válido.", 400);
  const { error } = await ctx.supabase.from("studio_integrations").upsert({
    studio_id: studioId,
    provider: "mercadopago",
    config: { access_token: accessToken },
    updated_at: new Date().toISOString(),
  }, { onConflict: "studio_id,provider" });
  if (error) {
    console.error("No se pudo guardar la integración de Mercado Pago.", error);
    return jsonError("No se pudo guardar la integración.", 400);
  }
  return NextResponse.json({ configured: true }, { headers: { "Cache-Control": "private, no-store" } });
}
