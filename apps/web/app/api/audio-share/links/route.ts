import { NextResponse, type NextRequest } from "next/server";
import { createAudioShareToken, hashAudioShareToken } from "../../../../lib/audio-share-token";
import { decryptAudioShareToken, encryptAudioShareToken } from "../../../../lib/audio-share-token-crypto";
import { createAdminClient } from "../../../../lib/supabase/admin";
import { createClient } from "../../../../lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const managerRoles = ["owner", "admin", "production"];

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
    },
  });
}

async function authorizedManager(request: NextRequest, studioId: string) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError) throw new Error(`No se pudo validar la sesión: ${authError.message}`);
  if (!user) return { response: jsonError("Inicia sesión para administrar este enlace.", 401) } as const;

  const { data: membership, error: membershipError } = await supabase.from("studio_memberships")
    .select("role")
    .eq("studio_id", studioId)
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle();
  if (membershipError) throw new Error(`No se pudo validar el acceso al estudio: ${membershipError.message}`);
  if (!membership || !managerRoles.includes(membership.role)) {
    return { response: jsonError("No tienes permiso para administrar enlaces de este estudio.", 403) } as const;
  }
  return { supabase, user } as const;
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (origin && origin !== request.nextUrl.origin) return jsonError("Solicitud no válida.", 403);

  let body: { studioId?: unknown; workId?: unknown };
  try {
    body = await request.json() as typeof body;
  } catch {
    return jsonError("La solicitud no contiene JSON válido.", 400);
  }
  const studioId = typeof body.studioId === "string" ? body.studioId : "";
  const workId = typeof body.workId === "string" ? body.workId : "";
  if (!uuidPattern.test(studioId) || !uuidPattern.test(workId)) {
    return jsonError("El estudio o la obra no son válidos.", 400);
  }

  try {
    const authorization = await authorizedManager(request, studioId);
    if ("response" in authorization) return authorization.response;

    const token = createAudioShareToken();
    const supabase = createAdminClient();
    const { data, error } = await supabase.from("work_audio_share_links")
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

    return NextResponse.json({ ...data, token }, {
      headers: {
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "no-referrer",
        "X-Robots-Tag": "noindex, nofollow, noarchive",
      },
    });
  } catch (error) {
    console.error("Audio share link creation failed:", error instanceof Error ? error.message : "Unknown error");
    return jsonError(error instanceof Error ? error.message : "No se pudo crear el enlace.", 503);
  }
}

export async function GET(request: NextRequest) {
  const studioId = request.nextUrl.searchParams.get("studioId") ?? "";
  const workId = request.nextUrl.searchParams.get("workId") ?? "";
  const shareId = request.nextUrl.searchParams.get("shareId") ?? "";
  if (![studioId, workId, shareId].every((id) => uuidPattern.test(id))) {
    return jsonError("El enlace solicitado no es válido.", 400);
  }

  try {
    const authorization = await authorizedManager(request, studioId);
    if ("response" in authorization) return authorization.response;

    const admin = createAdminClient();
    const { data, error } = await admin.from("work_audio_share_links")
      .select("token_ciphertext, revoked_at")
      .eq("studio_id", studioId)
      .eq("work_id", workId)
      .eq("id", shareId)
      .maybeSingle();
    if (error) throw new Error(`No se pudo recuperar el enlace: ${error.message}`);
    if (!data || data.revoked_at) return jsonError("El enlace no existe o ya fue revocado.", 404);
    if (!data.token_ciphertext) {
      return jsonError("Este enlace se creó antes de habilitar la recuperación segura. Revócalo y crea uno nuevo.", 409);
    }

    return NextResponse.json({ token: decryptAudioShareToken(data.token_ciphertext) }, {
      headers: {
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "no-referrer",
        "X-Robots-Tag": "noindex, nofollow, noarchive",
      },
    });
  } catch (error) {
    console.error("Audio share link retrieval failed:", error instanceof Error ? error.message : "Unknown error");
    return jsonError(error instanceof Error ? error.message : "No se pudo recuperar el enlace.", 503);
  }
}
