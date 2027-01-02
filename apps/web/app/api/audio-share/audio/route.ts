import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { findActiveAudioShare, audioShareCookieName } from "../../../../lib/audio-share-server";
import { isAudioShareToken } from "../../../../lib/audio-share-token";
import { streamDriveAudio } from "../../../../lib/drive-audio-response";
import { parseDriveAudioLink } from "../../../../lib/drive-audio";
import { enforceRateLimit } from "../../../../lib/security/rate-limit";
import { createAdminClient } from "../../../../lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function unavailable() {
  return new NextResponse("Esta vista previa no está disponible.", {
    status: 404,
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Type": "text/plain; charset=utf-8",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
    },
  });
}

export async function GET(request: NextRequest) {
  const rateLimited = await enforceRateLimit(request, {
    keyPrefix: "audio-share:stream",
    limit: 120,
    windowMs: 60_000,
    message: "Demasiadas solicitudes de reproducción. Espera un momento.",
  });
  if (rateLimited) return rateLimited;

  const cookieStore = await cookies();
  const token = cookieStore.get(audioShareCookieName)?.value ?? "";
  if (!isAudioShareToken(token)) return unavailable();

  try {
    const share = await findActiveAudioShare(token);
    if (!share) return unavailable();
    const download = request.nextUrl.searchParams.get("download") === "1";
    if (download && !share.allow_downloads) {
      return new NextResponse("La descarga no está habilitada para este enlace.", {
        status: 403,
        headers: {
          "Cache-Control": "private, no-store",
          "Content-Type": "text/plain; charset=utf-8",
          "Referrer-Policy": "no-referrer",
          "X-Content-Type-Options": "nosniff",
          "X-Robots-Tag": "noindex, nofollow, noarchive",
        },
      });
    }

    const supabase = createAdminClient();
    const { data: work, error } = await supabase
      .from("works")
      .select("audio_drive_url")
      .eq("studio_id", share.studio_id)
      .eq("id", share.work_id)
      .maybeSingle();
    if (error) {
      console.error("Shared audio work lookup failed:", error.code ?? error.message);
      return new NextResponse("No se pudo cargar la vista previa.", { status: 503 });
    }

    const driveLink = work?.audio_drive_url ? parseDriveAudioLink(work.audio_drive_url) : null;
    if (!driveLink) return unavailable();
    return await streamDriveAudio(
      driveLink.downloadUrl,
      request.headers.get("range"),
      download ? "attachment" : "inline",
    );
  } catch (error) {
    console.error("Shared audio streaming failed:", error instanceof Error ? error.message : "Unknown error");
    return new NextResponse("No se pudo cargar la vista previa.", { status: 503 });
  }
}
