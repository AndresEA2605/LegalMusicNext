import { NextRequest, NextResponse } from "next/server";
import { parseDriveAudioLink } from "../../../../../lib/drive-audio";
import { streamDriveAudio } from "../../../../../lib/drive-audio-response";
import { streamPrivateDriveAudio } from "../../../../../lib/google-drive-service";
import { enforceRateLimit } from "../../../../../lib/security/rate-limit";
import { streamStorageAudio } from "../../../../../lib/storage-audio-response";
import { createClient } from "../../../../../lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type PlaybackStatus = "available" | "unavailable" | "unknown";
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function statusResponse(status: PlaybackStatus, message: string, httpStatus = 200) {
  return NextResponse.json(
    { status, message },
    {
      status: httpStatus,
      headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
    },
  );
}

async function inspectAudioResponse(response: Response) {
  const contentType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
  const available = (response.status === 200 || response.status === 206) && contentType.startsWith("audio/");
  try {
    await response.body?.cancel();
  } catch {
    /* The probe only needs response headers and one byte. */
  }
  return { available, status: response.status, isAudio: contentType.startsWith("audio/") };
}

function deniedMessage(status: number, isAudio: boolean) {
  if (status === 403)
    return "Drive no permite leer este archivo. Comparte la carpeta con la cuenta técnica de LegalMusic como Lector o habilita el acceso por enlace.";
  if (status === 404) return "El archivo de audio ya no existe o no está compartido con LegalMusic.";
  if (status === 415 || !isAudio) return "El enlace no apunta a un formato de audio compatible.";
  return "No se pudo confirmar el acceso al audio. Inténtalo de nuevo.";
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ workId: string }> }) {
  const { workId } = await params;
  const studioId = request.nextUrl.searchParams.get("studioId") ?? "";
  if (!uuidPattern.test(workId) || !uuidPattern.test(studioId)) {
    return statusResponse("unknown", "La solicitud no es válida.", 400);
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) return statusResponse("unknown", "Inicia sesión para comprobar el audio.", 401);

  const rateLimited = await enforceRateLimit(request, {
    keyPrefix: "works:playback-status",
    limit: 60,
    windowMs: 60_000,
    identifier: user.id,
  });
  if (rateLimited) return rateLimited;

  const { data: access, error: accessError } = await supabase.rpc("get_work_audio_access", {
    target_work_id: workId,
    target_file_id: null,
  });
  if (accessError) {
    return statusResponse(
      "unknown",
      accessError.code === "42501" ? "No tienes acceso a esta obra." : "No se pudo comprobar el audio.",
      accessError.code === "42501" ? 404 : 500,
    );
  }
  if (typeof access !== "object" || access === null || Array.isArray(access)) {
    return statusResponse("unknown", "No tienes acceso a esta obra.", 404);
  }
  const work = access as Record<string, unknown>;
  if (work.studio_id !== studioId) {
    return statusResponse("unknown", "No tienes acceso a esta obra.", 404);
  }

  try {
    const rawDriveUrl = typeof work.audio_drive_url === "string" ? work.audio_drive_url : null;
    const driveLink = rawDriveUrl ? parseDriveAudioLink(rawDriveUrl) : null;
    if (driveLink) {
      const response = process.env.GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON_BASE64
        ? await streamPrivateDriveAudio(driveLink.fileId, "bytes=0-0")
        : await streamDriveAudio(driveLink.downloadUrl, "bytes=0-0", "inline");
      const result = await inspectAudioResponse(response);
      if (result.available) return statusResponse("available", "Se puede reproducir.");
      const status =
        result.status === 401 || result.status === 403 || result.status === 404 || result.status === 415
          ? "unavailable"
          : "unknown";
      return statusResponse(status, deniedMessage(result.status, result.isAudio));
    }

    const storagePath = typeof work.storage_path === "string" ? work.storage_path : null;
    if (!storagePath) return statusResponse("unavailable", "Esta obra no tiene un audio vinculado.");

    const { data: signedFile, error: signedUrlError } = await supabase.storage
      .from("legalmusic-private")
      .createSignedUrl(storagePath, 60);
    if (signedUrlError || !signedFile?.signedUrl) {
      return statusResponse("unavailable", "El archivo de audio no está disponible en el almacenamiento.");
    }
    const response = await streamStorageAudio(signedFile.signedUrl, "bytes=0-0");
    const result = await inspectAudioResponse(response);
    if (result.available) return statusResponse("available", "Se puede reproducir.");
    const status = result.status === 403 || result.status === 404 || result.status === 415 ? "unavailable" : "unknown";
    return statusResponse(status, deniedMessage(result.status, result.isAudio));
  } catch {
    return statusResponse("unknown", "No se pudo comprobar el audio. Inténtalo de nuevo.");
  }
}
