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

  const { data: work, error: workError } = await supabase.from("works")
    .select("studio_id")
    .eq("id", workId)
    .maybeSingle();
  if (workError) return errorResponse("No se pudo validar el acceso a la obra.", 500);
  if (!work) return errorResponse("No tienes acceso a esta obra.", 404);

  const { data: linkedFile, error: linkError } = await supabase.from("file_works")
    .select("file_id")
    .eq("studio_id", work.studio_id)
    .eq("work_id", workId)
    .eq("file_id", fileId)
    .maybeSingle();
  if (linkError) return errorResponse("No se pudo validar el archivo de audio.", 500);
  if (!linkedFile) return errorResponse("El archivo no está vinculado a esta obra.", 404);

  const { data: file, error: fileError } = await supabase.from("files")
    .select("storage_path, media_type")
    .eq("studio_id", work.studio_id)
    .eq("id", fileId)
    .like("media_type", "audio/%")
    .maybeSingle();
  if (fileError) return errorResponse("No se pudo preparar el archivo de audio.", 500);
  if (!file) return errorResponse("El archivo de audio no existe.", 404);

  const { data: signedFile, error: signedUrlError } = await supabase.storage
    .from("legalmusic-private")
    .createSignedUrl(file.storage_path, 60);
  if (signedUrlError || !signedFile?.signedUrl) {
    return errorResponse("No se pudo preparar el archivo de audio.", 503);
  }

  return streamStorageAudio(signedFile.signedUrl, request.headers.get("range"));
}
