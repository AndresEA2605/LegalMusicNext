import { NextResponse, type NextRequest } from "next/server";
import { findActiveAudioShare, audioShareCookieName } from "../../../../lib/audio-share-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (origin && origin !== request.nextUrl.origin) {
    return NextResponse.json({ error: "Solicitud no válida." }, { status: 403 });
  }

  const authorization = request.headers.get("authorization") ?? "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) return NextResponse.json({ error: "El enlace de audio no es válido o fue revocado." }, { status: 404 });

  try {
    const share = await findActiveAudioShare(token);
    if (!share) return NextResponse.json({ error: "El enlace de audio no es válido o fue revocado." }, { status: 404 });

    const response = NextResponse.json({ success: true, allowDownloads: share.allow_downloads }, {
      headers: {
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "X-Robots-Tag": "noindex, nofollow, noarchive",
      },
    });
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
    return NextResponse.json({ error: "No se pudo validar el enlace de audio." }, { status: 503 });
  }
}
