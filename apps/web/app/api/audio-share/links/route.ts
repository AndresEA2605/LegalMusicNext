import { NextResponse, type NextRequest } from "next/server";
import { createAudioShareToken, hashAudioShareToken } from "../../../../lib/audio-share-token";
import { decryptAudioShareToken, encryptAudioShareToken } from "../../../../lib/audio-share-token-crypto";
import { assertSameOrigin, jsonError, parseJsonBody } from "../../../../lib/security/http";
import { enforceRateLimit } from "../../../../lib/security/rate-limit";
import { isUuid, validateAudioShareLinkInput } from "../../../../lib/security/validators";
import { createAdminClient } from "../../../../lib/supabase/admin";
import { createClient } from "../../../../lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const managerRoles = ["owner", "admin", "production"];
const privateShareHeaders = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
};

async function authorizedManager(studioId: string) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError) throw new Error(`No se pudo validar la sesión: ${authError.message}`);
  if (!user)
    return { response: jsonError("Inicia sesión para administrar este enlace.", 401, privateShareHeaders) } as const;

  const { data: membership, error: membershipError } = await supabase
    .from("studio_memberships")
    .select("role")
    .eq("studio_id", studioId)
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle();
  if (membershipError) throw new Error(`No se pudo validar el acceso al estudio: ${membershipError.message}`);
  if (!membership || !managerRoles.includes(membership.role)) {
    return {
      response: jsonError("No tienes permiso para administrar enlaces de este estudio.", 403, privateShareHeaders),
    } as const;
  }
  return { supabase, user } as const;
}

export async function POST(request: NextRequest) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const bodyResult = await parseJsonBody(request, { maxBytes: 4_096 });
  if (!bodyResult.ok) return bodyResult.response;

  const validated = validateAudioShareLinkInput(bodyResult.data);
  if (!validated.ok) return jsonError(validated.error, 400, privateShareHeaders);
  const { studioId, workId } = validated;

  try {
    const authorization = await authorizedManager(studioId);
    if ("response" in authorization) return authorization.response;

    const rateLimited = await enforceRateLimit(request, {
      keyPrefix: "audio-share:links:create",
      limit: 30,
      windowMs: 60_000,
      identifier: authorization.user.id,
    });
    if (rateLimited) return rateLimited;

    const token = createAudioShareToken();
    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from("work_audio_share_links")
      .insert({
        studio_id: studioId,
        work_id: workId,
        token_hash: await hashAudioShareToken(token),
        token_ciphertext: encryptAudioShareToken(token),
        created_by: authorization.user.id,
      })
      .select("id, created_at, revoked_at, allow_downloads")
      .single();
    if (error) throw new Error(`No se pudo crear el enlace de escucha: ${error.message}`);

    return NextResponse.json({ ...data, token }, { headers: privateShareHeaders });
  } catch (error) {
    console.error("Audio share link creation failed:", error instanceof Error ? error.message : "Unknown error");
    return jsonError("No se pudo crear el enlace de escucha. Inténtalo de nuevo.", 503, privateShareHeaders);
  }
}

export async function GET(request: NextRequest) {
  const studioId = request.nextUrl.searchParams.get("studioId") ?? "";
  const workId = request.nextUrl.searchParams.get("workId") ?? "";
  const shareId = request.nextUrl.searchParams.get("shareId") ?? "";
  if (!isUuid(studioId) || !isUuid(workId) || !isUuid(shareId)) {
    return jsonError("El enlace solicitado no es válido.", 400, privateShareHeaders);
  }

  try {
    const authorization = await authorizedManager(studioId);
    if ("response" in authorization) return authorization.response;

    const rateLimited = await enforceRateLimit(request, {
      keyPrefix: "audio-share:links:read",
      limit: 60,
      windowMs: 60_000,
      identifier: authorization.user.id,
    });
    if (rateLimited) return rateLimited;

    const admin = createAdminClient();
    const { data, error } = await admin
      .from("work_audio_share_links")
      .select("token_ciphertext, revoked_at")
      .eq("studio_id", studioId)
      .eq("work_id", workId)
      .eq("id", shareId)
      .maybeSingle();
    if (error) throw new Error(`No se pudo recuperar el enlace: ${error.message}`);
    if (!data || data.revoked_at) return jsonError("El enlace no existe o ya fue revocado.", 404, privateShareHeaders);
    if (!data.token_ciphertext) {
      return jsonError(
        "Este enlace se creó antes de habilitar la recuperación segura. Revócalo y crea uno nuevo.",
        409,
        privateShareHeaders,
      );
    }

    return NextResponse.json(
      { token: decryptAudioShareToken(data.token_ciphertext) },
      { headers: privateShareHeaders },
    );
  } catch (error) {
    console.error("Audio share link retrieval failed:", error instanceof Error ? error.message : "Unknown error");
    return jsonError("No se pudo recuperar el enlace de escucha. Inténtalo de nuevo.", 503, privateShareHeaders);
  }
}
