import "server-only";

import { NextResponse } from "next/server";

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

export async function streamDriveAudio(
  downloadUrl: string,
  range: string | null,
  disposition: "inline" | "attachment",
) {
  let upstream: Response;
  try {
    const headers = new Headers();
    if (range) headers.set("Range", range);
    upstream = await fetch(downloadUrl, {
      headers,
      redirect: "follow",
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    return errorResponse("No se pudo conectar con Google Drive. Inténtalo de nuevo.", 502);
  }

  if (upstream.status !== 200 && upstream.status !== 206) {
    await upstream.body?.cancel();
    const status = upstream.status === 401 || upstream.status === 403 ? 403 : 502;
    return errorResponse(
      status === 403
        ? "No se pudo leer el archivo. Configura acceso de Lector para la cuenta tecnica de la app o habilita el acceso por enlace."
        : "Google Drive no pudo entregar el archivo de audio.",
      status,
    );
  }

  const contentType = upstream.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
  if (!contentType.startsWith("audio/")) {
    await upstream.body?.cancel();
    return errorResponse("El enlace de Google Drive no apunta a un archivo de audio compatible.", 415);
  }

  const responseHeaders = new Headers({
    "Accept-Ranges": upstream.headers.get("accept-ranges") ?? "bytes",
    "Cache-Control": "private, no-store",
    "Content-Disposition": disposition,
    "Content-Type": contentType,
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow, noarchive",
  });
  for (const header of ["content-length", "content-range"]) {
    const value = upstream.headers.get(header);
    if (value) responseHeaders.set(header, value);
  }

  return new Response(upstream.body, {
    status: upstream.status,
    headers: responseHeaders,
  });
}
