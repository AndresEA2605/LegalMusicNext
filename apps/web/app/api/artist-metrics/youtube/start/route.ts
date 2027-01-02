import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { authorizeArtistConnection } from "../../../../../lib/artist-metrics/auth";
import { youtubeOAuthCookieName, youtubeOAuthUrl } from "../../../../../lib/artist-metrics/youtube";
import { assertSameOrigin, jsonError, parseJsonBody } from "../../../../../lib/security/http";
import { enforceRateLimit } from "../../../../../lib/security/rate-limit";
import { validateArtistMetricsTarget } from "../../../../../lib/security/validators";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const bodyResult = await parseJsonBody<{ studioId?: unknown; personId?: unknown }>(request, { maxBytes: 4_096 });
  if (!bodyResult.ok) return bodyResult.response;

  const target = validateArtistMetricsTarget(bodyResult.data.studioId, bodyResult.data.personId);
  if (!target) return jsonError("Selecciona un artista válido.", 400);

  try {
    const { user } = await authorizeArtistConnection(target.studioId, target.personId, "connect");
    const rateLimited = await enforceRateLimit(request, {
      keyPrefix: "artist-metrics:youtube:start",
      limit: 20,
      windowMs: 60_000,
      identifier: user.id,
    });
    if (rateLimited) return rateLimited;

    const nonce = randomBytes(32).toString("base64url");
    const url = youtubeOAuthUrl({ studioId: target.studioId, personId: target.personId, userId: user.id, nonce });
    const response = NextResponse.json({ url }, { headers: { "Cache-Control": "private, no-store" } });
    response.cookies.set(youtubeOAuthCookieName(), nonce, {
      httpOnly: true,
      secure: request.nextUrl.protocol === "https:",
      sameSite: "lax",
      path: "/api/artist-metrics/youtube/callback",
      maxAge: 600,
    });
    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown";
    if (message === "auth_required") return jsonError("Inicia sesión para conectar YouTube.", 401);
    if (message === "artist_access_denied") {
      return jsonError("Solo el artista o el equipo autorizado pueden conectar esta cuenta.", 403);
    }
    const missingConfig = message.includes("Falta configurar") || message.includes("ARTIST_METRICS_ENCRYPTION_KEY");
    return jsonError(
      missingConfig
        ? "La conexión de YouTube todavía requiere configuración del servidor."
        : "No se pudo iniciar la conexión con YouTube.",
      missingConfig ? 503 : 500,
    );
  }
}
