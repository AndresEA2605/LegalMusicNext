import { NextRequest, NextResponse } from "next/server";
import { assertSameOrigin, jsonError, parseJsonBody } from "../../../../lib/security/http";
import { enforceRateLimit } from "../../../../lib/security/rate-limit";
import { isUuid, validateMercadoPagoTokenBody } from "../../../../lib/security/validators";
import { createAdminClient } from "../../../../lib/supabase/admin";
import { createClient } from "../../../../lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function getContext(studioId: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: jsonError("No autorizado.", 401) } as const;

  const { data: membership } = await supabase
    .from("studio_memberships")
    .select("role")
    .eq("studio_id", studioId)
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle();
  const role = (membership as { role?: string } | null)?.role;
  if (!role || !["owner", "admin"].includes(role)) {
    return { error: jsonError("Solo owner/admin puede configurar integraciones.", 403) } as const;
  }
  return { supabase, user, role } as const;
}

export async function GET(request: NextRequest) {
  const studioId = request.nextUrl.searchParams.get("studioId") ?? "";
  if (!isUuid(studioId)) return jsonError("studioId requerido.", 400);

  const ctx = await getContext(studioId);
  if ("error" in ctx) return ctx.error;

  const admin = createAdminClient();
  const { data } = await admin
    .from("studio_integrations")
    .select("config, updated_at")
    .eq("studio_id", studioId)
    .eq("provider", "mercadopago")
    .maybeSingle();
  const row = data as { config?: { access_token?: unknown }; updated_at?: string | null } | null;
  const token = typeof row?.config?.access_token === "string" ? row.config.access_token : "";
  return NextResponse.json(
    { configured: Boolean(token), updatedAt: row?.updated_at ?? null },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

export async function POST(request: NextRequest) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const bodyResult = await parseJsonBody(request, { maxBytes: 8_192 });
  if (!bodyResult.ok) return bodyResult.response;

  const validated = validateMercadoPagoTokenBody(bodyResult.data);
  if (!validated.ok) return jsonError(validated.error, 400);
  const { studioId, accessToken } = validated;

  const ctx = await getContext(studioId);
  if ("error" in ctx) return ctx.error;

  const rateLimited = await enforceRateLimit(request, {
    keyPrefix: "studio-integrations:mercadopago",
    limit: 20,
    windowMs: 60_000,
    identifier: ctx.user.id,
  });
  if (rateLimited) return rateLimited;

  const admin = createAdminClient();

  if (!accessToken) {
    const { error } = await admin
      .from("studio_integrations")
      .delete()
      .eq("studio_id", studioId)
      .eq("provider", "mercadopago");
    if (error) {
      console.error("No se pudo quitar la integración de Mercado Pago.", error.code ?? error.message);
      return jsonError("No se pudo quitar la integración.", 400);
    }
    return NextResponse.json({ configured: false }, { headers: { "Cache-Control": "private, no-store" } });
  }

  const { error } = await admin.from("studio_integrations").upsert(
    {
      studio_id: studioId,
      provider: "mercadopago",
      config: { access_token: accessToken },
      updated_at: new Date().toISOString(),
    },
    { onConflict: "studio_id,provider" },
  );
  if (error) {
    console.error("No se pudo guardar la integración de Mercado Pago.", error.code ?? error.message);
    return jsonError("No se pudo guardar la integración.", 400);
  }
  return NextResponse.json({ configured: true }, { headers: { "Cache-Control": "private, no-store" } });
}
