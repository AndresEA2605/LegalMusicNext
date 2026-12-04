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

export async function streamStorageAudio(signedUrl: string, range: string | null) {
  let upstream: Response;
  try {
    const headers = new Headers();
    if (range) headers.set("Range", range);
    upstream = await fetch(signedUrl, {
      headers,
      redirect: "follow",
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    return errorResponse("No se pudo conectar con el almacenamiento de audio. Inténtalo de nuevo.", 502);
  }

  if (upstream.status !== 200 && upstream.status !== 206) {
    await upstream.body?.cancel();
    return errorResponse("El almacenamiento no pudo entregar el archivo de audio.", 502);
  }

  const contentType = upstream.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
  if (!contentType.startsWith("audio/")) {
    await upstream.body?.cancel();
    return errorResponse("El archivo vinculado no es un audio compatible.", 415);
  }

  const responseHeaders = new Headers({
    "Accept-Ranges": upstream.headers.get("accept-ranges") ?? "bytes",
    "Cache-Control": "private, no-store",
    "Content-Disposition": "inline",
    "Content-Type": contentType,
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow, noarchive",
  });
  for (const header of ["content-length", "content-range"]) {
    const value = upstream.headers.get(header);
    if (value) responseHeaders.set(header, value);
  }

  return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
}
