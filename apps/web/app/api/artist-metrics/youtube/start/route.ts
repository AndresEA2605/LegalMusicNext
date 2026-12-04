import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { authorizeArtistConnection } from "../../../../../lib/artist-metrics/auth";
import { youtubeOAuthCookieName, youtubeOAuthUrl } from "../../../../../lib/artist-metrics/youtube";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (origin && origin !== request.nextUrl.origin) return NextResponse.json({ error: "Solicitud no válida." }, { status: 403 });
  try {
    const body = await request.json() as { studioId?: unknown; personId?: unknown };
    if (typeof body.studioId !== "string" || typeof body.personId !== "string") return NextResponse.json({ error: "Selecciona un artista válido." }, { status: 400 });
    const { user } = await authorizeArtistConnection(body.studioId, body.personId, "connect");
    const nonce = randomBytes(32).toString("base64url");
    const url = youtubeOAuthUrl({ studioId: body.studioId, personId: body.personId, userId: user.id, nonce });
    const response = NextResponse.json({ url }, { headers: { "Cache-Control": "private, no-store" } });
    response.cookies.set(youtubeOAuthCookieName(), nonce, { httpOnly: true, secure: request.nextUrl.protocol === "https:", sameSite: "lax", path: "/api/artist-metrics/youtube/callback", maxAge: 600 });
    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown";
    if (message === "auth_required") return NextResponse.json({ error: "Inicia sesión para conectar YouTube." }, { status: 401 });
    if (message === "artist_access_denied") return NextResponse.json({ error: "Solo el artista o el equipo autorizado pueden conectar esta cuenta." }, { status: 403 });
    const missingConfig = message.includes("Falta configurar") || message.includes("ARTIST_METRICS_ENCRYPTION_KEY");
    return NextResponse.json({ error: missingConfig ? "La conexión de YouTube todavía requiere configuración del servidor." : "No se pudo iniciar la conexión con YouTube." }, { status: missingConfig ? 503 : 500 });
  }
}
