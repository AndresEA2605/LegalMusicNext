import { NextResponse, type NextRequest } from "next/server";
import { streamDriveAudio } from "../../../../../lib/drive-audio-response";
import { streamPrivateDriveAudio } from "../../../../../lib/google-drive-service";
import { parseDriveAudioLink } from "../../../../../lib/drive-audio";
import { createClient } from "../../../../../lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function errorResponse(message: string, status: number) {
  return new NextResponse(message, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Type": "text/plain; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ workId: string }> },
) {
  const { workId } = await params;
  const studioId = request.nextUrl.searchParams.get("studioId") ?? "";
  const fileId = request.nextUrl.searchParams.get("fileId") ?? "";
  const download = request.nextUrl.searchParams.get("download") === "1";
  if (download) return errorResponse("La descarga se habilita individualmente desde cada enlace compartido.", 403);

  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(workId)
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(studioId)
    || !/^[a-zA-Z0-9_-]{10,}$/.test(fileId)
  ) {
    return errorResponse("La solicitud de audio no es válida.", 400);
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return errorResponse("Inicia sesión para escuchar este audio.", 401);

  const { data: access, error: accessError } = await supabase.rpc("get_work_audio_access", {
    target_work_id: workId,
    target_file_id: null,
  });
  if (accessError) return errorResponse("No se pudo validar el acceso a la obra.", accessError.code === "42501" ? 404 : 500);
  if (typeof access !== "object" || access === null || Array.isArray(access)) {
    return errorResponse("No tienes acceso a esta obra.", 404);
  }
  const audioAccess = access as Record<string, unknown>;
  if (audioAccess.studio_id !== studioId) return errorResponse("No tienes acceso a esta obra.", 404);
  const driveLink = typeof audioAccess.audio_drive_url === "string" ? parseDriveAudioLink(audioAccess.audio_drive_url) : null;
  if (!driveLink || driveLink.fileId !== fileId) {
    return errorResponse("El enlace de audio de esta obra ya no está disponible.", 404);
  }

  if (process.env.GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON_BASE64) {
    return streamPrivateDriveAudio(driveLink.fileId, request.headers.get("range"));
  }

  return streamDriveAudio(driveLink.downloadUrl, request.headers.get("range"), "inline");
}
