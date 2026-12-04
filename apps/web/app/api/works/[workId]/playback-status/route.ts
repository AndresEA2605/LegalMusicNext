import { NextRequest, NextResponse } from "next/server";
import { parseDriveAudioLink } from "../../../../../lib/drive-audio";
import { streamDriveAudio } from "../../../../../lib/drive-audio-response";
import { streamPrivateDriveAudio } from "../../../../../lib/google-drive-service";
import { streamStorageAudio } from "../../../../../lib/storage-audio-response";
import { createClient } from "../../../../../lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type PlaybackStatus = "available" | "unavailable" | "unknown";
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function statusResponse(status: PlaybackStatus, message: string, httpStatus = 200) {
  return NextResponse.json({ status, message }, {
    status: httpStatus,
    headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}

async function inspectAudioResponse(response: Response) {
  const contentType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
  const available = (response.status === 200 || response.status === 206) && contentType.startsWith("audio/");
  try { await response.body?.cancel(); } catch { /* The probe only needs response headers and one byte. */ }
  return { available, status: response.status, isAudio: contentType.startsWith("audio/") };
}

function deniedMessage(status: number, isAudio: boolean) {
  if (status === 403) return "Drive no permite leer este archivo. Comparte la carpeta con la cuenta técnica de LegalMusic como Lector o habilita el acceso por enlace.";
  if (status === 404) return "El archivo de audio ya no existe o no está compartido con LegalMusic.";
  if (status === 415 || !isAudio) return "El enlace no apunta a un formato de audio compatible.";
  return "No se pudo confirmar el acceso al audio. Inténtalo de nuevo.";
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ workId: string }> },
) {
  const { workId } = await params;
  const studioId = request.nextUrl.searchParams.get("studioId") ?? "";
  if (!uuidPattern.test(workId) || !uuidPattern.test(studioId)) {
    return statusResponse("unknown", "La solicitud no es válida.", 400);
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return statusResponse("unknown", "Inicia sesión para comprobar el audio.", 401);

  const { data: work, error: workError } = await supabase.from("works")
    .select("audio_drive_url")
    .eq("studio_id", studioId)
    .eq("id", workId)
    .maybeSingle();
  if (workError) return statusResponse("unknown", "No se pudo comprobar el audio.", 500);
  if (!work) return statusResponse("unknown", "No tienes acceso a esta obra.", 404);

  try {
    const driveLink = work.audio_drive_url ? parseDriveAudioLink(work.audio_drive_url) : null;
    if (driveLink) {
      const response = process.env.GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON_BASE64
        ? await streamPrivateDriveAudio(driveLink.fileId, "bytes=0-0")
        : await streamDriveAudio(driveLink.downloadUrl, "bytes=0-0", "inline");
      const result = await inspectAudioResponse(response);
      if (result.available) return statusResponse("available", "Se puede reproducir.");
      const status = result.status === 401 || result.status === 403 || result.status === 404 || result.status === 415
        ? "unavailable"
        : "unknown";
      return statusResponse(status, deniedMessage(result.status, result.isAudio));
    }

    const { data: links, error: linksError } = await supabase.from("file_works")
      .select("file_id")
      .eq("studio_id", studioId)
      .eq("work_id", workId);
    if (linksError) return statusResponse("unknown", "No se pudo comprobar el audio.", 500);
    const fileIds = (links ?? []).map((link) => link.file_id);
    if (!fileIds.length) return statusResponse("unavailable", "Esta obra no tiene un audio vinculado.");

    const { data: files, error: filesError } = await supabase.from("files")
      .select("id, storage_path")
      .eq("studio_id", studioId)
      .in("id", fileIds)
      .like("media_type", "audio/%")
      .order("created_at", { ascending: false })
      .limit(1);
    if (filesError) return statusResponse("unknown", "No se pudo comprobar el audio.", 500);
    const file = files?.[0];
    if (!file) return statusResponse("unavailable", "Esta obra no tiene un audio vinculado.");

    const { data: signedFile, error: signedUrlError } = await supabase.storage
      .from("legalmusic-private")
      .createSignedUrl(file.storage_path, 60);
    if (signedUrlError || !signedFile?.signedUrl) {
      return statusResponse("unavailable", "El archivo de audio no está disponible en el almacenamiento.");
    }
    const response = await streamStorageAudio(signedFile.signedUrl, "bytes=0-0");
    const result = await inspectAudioResponse(response);
    if (result.available) return statusResponse("available", "Se puede reproducir.");
    const status = result.status === 403 || result.status === 404 || result.status === 415
      ? "unavailable"
      : "unknown";
    return statusResponse(status, deniedMessage(result.status, result.isAudio));
  } catch {
    return statusResponse("unknown", "No se pudo comprobar el audio. Inténtalo de nuevo.");
  }
}
