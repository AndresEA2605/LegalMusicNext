import { NextResponse, type NextRequest } from "next/server";
import { getPlatformAdminApiContext } from "../../../../../lib/platform-admin-api";
import { isPlatformAdminUserId } from "../../../../../lib/platform-admin";
import { assertSameOrigin, jsonError, parseJsonBody } from "../../../../../lib/security/http";
import { enforceRateLimit } from "../../../../../lib/security/rate-limit";
import { isUuid, validateAdminAccountStatusBody } from "../../../../../lib/security/validators";

export const dynamic = "force-dynamic";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ userId: string }> }) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const context = await getPlatformAdminApiContext();
  if ("response" in context) return context.response;

  const rateLimited = await enforceRateLimit(request, {
    keyPrefix: "admin:accounts:patch",
    limit: 30,
    windowMs: 60_000,
    identifier: context.user.id,
  });
  if (rateLimited) return rateLimited;

  const { userId } = await params;
  if (!isUuid(userId)) return jsonError("La cuenta no es válida.", 400);
  if (isPlatformAdminUserId(userId)) {
    return jsonError("Las cuentas administradoras se gestionan desde la configuración segura del servidor.", 403);
  }

  const bodyResult = await parseJsonBody(request, { maxBytes: 4_096 });
  if (!bodyResult.ok) return bodyResult.response;

  const validated = validateAdminAccountStatusBody(bodyResult.data);
  if (!validated.ok) return jsonError(validated.error, 400);

  const { data: current, error: currentError } = await context.supabase.auth.admin.getUserById(userId);
  if (currentError) {
    console.error("Platform admin account lookup failed:", currentError.message);
    return jsonError("No se pudo encontrar la cuenta.", 404);
  }
  const { data, error } = await context.supabase.auth.admin.updateUserById(userId, {
    ban_duration: validated.status === "suspended" ? "876000h" : "none",
  });
  if (error) {
    console.error("Platform admin account update failed:", error.message);
    return jsonError("No se pudo actualizar el acceso de la cuenta.", 500);
  }

  return NextResponse.json(
    {
      id: data.user.id,
      status: validated.status,
      bannedUntil: data.user.banned_until ?? null,
      previousStatus:
        current.user.banned_until && Date.parse(current.user.banned_until) > Date.now() ? "suspended" : "active",
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
