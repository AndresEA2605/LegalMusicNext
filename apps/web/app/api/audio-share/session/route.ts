import { NextResponse, type NextRequest } from "next/server";
import { findActiveAudioShare, audioShareCookieName } from "../../../../lib/audio-share-server";
import { isAudioShareToken } from "../../../../lib/audio-share-token";
import { assertSameOrigin, jsonError } from "../../../../lib/security/http";
import { enforceRateLimit } from "../../../../lib/security/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const rateLimited = await enforceRateLimit(request, {
    keyPrefix: "audio-share:session",
    limit: 20,
    windowMs: 60_000,
    message: "Demasiados intentos de apertura de enlace. Espera un minuto e inténtalo de nuevo.",
  });
  if (rateLimited) return rateLimited;

  const authorization = request.headers.get("authorization") ?? "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!isAudioShareToken(token)) {
    return jsonError("El enlace de audio no es válido o fue revocado.", 404, {
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
    });
  }

  try {
    const share = await findActiveAudioShare(token);
    if (!share) {
      return jsonError("El enlace de audio no es válido o fue revocado.", 404, {
        "Referrer-Policy": "no-referrer",
        "X-Robots-Tag": "noindex, nofollow, noarchive",
      });
    }

    const response = NextResponse.json(
      { success: true, allowDownloads: share.allow_downloads },
      {
        headers: {
          "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer",
          "X-Content-Type-Options": "nosniff",
          "X-Robots-Tag": "noindex, nofollow, noarchive",
        },
      },
    );
    response.cookies.set(audioShareCookieName, token, {
      httpOnly: true,
      maxAge: 60 * 60 * 2,
      path: "/api/audio-share",
      sameSite: "strict",
      secure: request.nextUrl.protocol === "https:",
    });
    return response;
  } catch (error) {
    console.error("Audio share session creation failed:", error instanceof Error ? error.message : "Unknown error");
    return jsonError("No se pudo validar el enlace de audio.", 503);
  }
}
