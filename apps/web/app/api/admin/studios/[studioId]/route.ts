import { NextResponse, type NextRequest } from "next/server";
import { captureServerException } from "../../../../../lib/observability/error-capture";
import { logServerEvent } from "../../../../../lib/observability/logger";
import { getPlatformAdminApiContext } from "../../../../../lib/platform-admin-api";
import { assertSameOrigin, jsonError, parseJsonBody } from "../../../../../lib/security/http";
import { enforceRateLimit } from "../../../../../lib/security/rate-limit";
import { isUuid, validateAdminStudioNameBody } from "../../../../../lib/security/validators";

export const dynamic = "force-dynamic";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ studioId: string }> }) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const context = await getPlatformAdminApiContext();
  if ("response" in context) return context.response;

  const rateLimited = await enforceRateLimit(request, {
    keyPrefix: "admin:studios:patch",
    limit: 30,
    windowMs: 60_000,
    identifier: context.user.id,
  });
  if (rateLimited) return rateLimited;

  const { studioId } = await params;
  if (!isUuid(studioId)) return jsonError("El estudio no es válido.", 400);

  const bodyResult = await parseJsonBody(request, { maxBytes: 4_096 });
  if (!bodyResult.ok) return bodyResult.response;

  const validated = validateAdminStudioNameBody(bodyResult.data);
  if (!validated.ok) return jsonError(validated.error, 400);

  const { data, error } = await context.supabase
    .from("studios")
    .update({ name: validated.name })
    .eq("id", studioId)
    .select("id, name, updated_at")
    .maybeSingle();
  if (error) {
    console.error("Platform admin studio update failed:", error.code ?? error.message);
    return jsonError("No se pudo actualizar el estudio.", 500);
  }
  if (!data) return jsonError("No se encontró el estudio.", 404);

  return NextResponse.json(data, { headers: { "Cache-Control": "private, no-store" } });
}

const AUDITED_STUDIO_TABLES = [
  "work_audio_share_links",
  "accounts_payable",
  "integration_connections",
  "files",
  "rider_microphones",
  "riders",
  "payments",
  "events",
  "contracts",
  "work_participants",
  "works",
  "people",
  "studio_invites",
  "studio_memberships",
] as const;

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ studioId: string }> }) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const context = await getPlatformAdminApiContext();
  if ("response" in context) return context.response;

  const rateLimited = await enforceRateLimit(request, {
    keyPrefix: "admin:studios:delete",
    limit: 10,
    windowMs: 60_000,
    identifier: context.user.id,
  });
  if (rateLimited) return rateLimited;

  const { studioId } = await params;
  if (!isUuid(studioId)) {
    return jsonError("El estudio no es válido.", 400);
  }

  const { data: existing, error: lookupError } = await context.supabase
    .from("studios")
    .select("id, name")
    .eq("id", studioId)
    .maybeSingle();
  if (lookupError) {
    console.error("Platform admin studio lookup failed:", lookupError.code ?? lookupError.message);
    return jsonError("No se pudo verificar el estudio.", 500);
  }
  if (!existing) {
    return jsonError("No se encontró el estudio.", 404);
  }

  // Delete audited child rows while the studio still exists so AFTER DELETE audit triggers succeed,
  // then clear audit_events (ON DELETE RESTRICT) before deleting the studio itself.
  for (const table of AUDITED_STUDIO_TABLES) {
    const { error: childError } = await context.supabase.from(table).delete().eq("studio_id", studioId);
    if (childError && childError.code !== "42P01") {
      console.error(`Platform admin studio cleanup failed on ${table}:`, childError.code ?? childError.message);
      return jsonError("No se pudo limpiar la información asociada del estudio.", 500);
    }
  }

  const { error: auditError } = await context.supabase.from("audit_events").delete().eq("studio_id", studioId);
  if (auditError) {
    console.error("Platform admin studio audit cleanup failed:", auditError.code ?? auditError.message);
    return jsonError("No se pudieron limpiar los registros de auditoría del estudio.", 500);
  }

  const { data: deleted, error: deleteError } = await context.supabase
    .from("studios")
    .delete()
    .eq("id", studioId)
    .select("id, name")
    .maybeSingle();
  if (deleteError) {
    await captureServerException(deleteError, {
      route: "/api/admin/studios/[studioId]",
      action: "studio_delete_failed",
      studioId,
      userId: context.user.id,
      digest: deleteError.code,
    });
    return jsonError("No se pudo eliminar el estudio.", 500);
  }
  if (!deleted) {
    return jsonError("No se encontró el estudio.", 404);
  }

  logServerEvent({
    level: "info",
    route: "/api/admin/studios/[studioId]",
    action: "studio_deleted",
    studioId,
    userId: context.user.id,
    statusCode: 200,
  });
  return NextResponse.json(
    { deleted: true, id: deleted.id, name: deleted.name },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
