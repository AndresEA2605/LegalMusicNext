import { NextResponse, type NextRequest } from "next/server";
import { getPlatformAdminApiContext } from "../../../../../lib/platform-admin-api";
import { assertSameOrigin, jsonError, parseJsonBody } from "../../../../../lib/security/http";
import { enforceRateLimit } from "../../../../../lib/security/rate-limit";
import { isUuid, validateAdminMembershipBody } from "../../../../../lib/security/validators";

export const dynamic = "force-dynamic";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ membershipId: string }> }) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const context = await getPlatformAdminApiContext();
  if ("response" in context) return context.response;

  const rateLimited = await enforceRateLimit(request, {
    keyPrefix: "admin:memberships:patch",
    limit: 30,
    windowMs: 60_000,
    identifier: context.user.id,
  });
  if (rateLimited) return rateLimited;

  const { membershipId } = await params;
  if (!isUuid(membershipId)) return jsonError("El permiso no es válido.", 400);

  const bodyResult = await parseJsonBody(request, { maxBytes: 4_096 });
  if (!bodyResult.ok) return bodyResult.response;

  const validated = validateAdminMembershipBody(bodyResult.data);
  if (!validated.ok) return jsonError(validated.error, 400);

  const { data, error } = await context.supabase
    .from("studio_memberships")
    .update(validated.updates)
    .eq("id", membershipId)
    .select("id, studio_id, user_id, role, status")
    .maybeSingle();
  if (error) {
    console.error("Platform admin membership update failed:", error.code ?? error.message);
    return jsonError("No se pudo actualizar el permiso.", 500);
  }
  if (!data) return jsonError("No se encontró el permiso.", 404);

  return NextResponse.json(data, { headers: { "Cache-Control": "private, no-store" } });
}
