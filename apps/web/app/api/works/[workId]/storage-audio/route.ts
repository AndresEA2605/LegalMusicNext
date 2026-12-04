import { NextRequest, NextResponse } from "next/server";
import { streamStorageAudio } from "../../../../../lib/storage-audio-response";
import { createClient } from "../../../../../lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function errorResponse(message: string, status: number) {
  return new NextResponse(message, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Type": "text/plain; charset=utf-8",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
    },
  });
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ workId: string }> },
) {
  const { workId } = await params;
  const fileId = request.nextUrl.searchParams.get("fileId") ?? "";
  if (!uuidPattern.test(workId) || !uuidPattern.test(fileId)) {
    return errorResponse("La solicitud de audio no es válida.", 400);
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return errorResponse("Inicia sesión para escuchar este audio.", 401);

  const { data: linkedFile, error: linkError } = await supabase.from("file_works")
    .select("studio_id, works!inner(id, studio_id), files!inner(storage_path, media_type, studio_id)")
    .eq("work_id", workId)
    .eq("file_id", fileId)
    .like("files.media_type", "audio/%")
    .maybeSingle();
  if (linkError) return errorResponse("No se pudo validar el archivo de audio.", 500);
  if (!linkedFile) return errorResponse("No tienes acceso a esta obra o el archivo no esta vinculado.", 404);
  const workRelation = Array.isArray(linkedFile.works) ? linkedFile.works[0] : linkedFile.works;
  const file = Array.isArray(linkedFile.files) ? linkedFile.files[0] : linkedFile.files;
  if (!workRelation || !file || linkedFile.studio_id !== workRelation.studio_id || file.studio_id !== workRelation.studio_id) {
    return errorResponse("No se pudo validar el archivo de audio.", 404);
  }

  const { data: signedFile, error: signedUrlError } = await supabase.storage
    .from("legalmusic-private")
    .createSignedUrl(file.storage_path, 60);
  if (signedUrlError || !signedFile?.signedUrl) {
    return errorResponse("No se pudo preparar el archivo de audio.", 503);
  }

  return streamStorageAudio(signedFile.signedUrl, request.headers.get("range"));
}
