import "server-only";

import { NextResponse, type NextRequest } from "next/server";

const DEFAULT_HEADERS: Record<string, string> = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};

export function jsonError(message: string, status: number, extraHeaders?: Record<string, string>) {
  return NextResponse.json(
    { error: message },
    {
      status,
      headers: extraHeaders ? { ...DEFAULT_HEADERS, ...extraHeaders } : DEFAULT_HEADERS,
    },
  );
}

export function assertSameOrigin(request: NextRequest): NextResponse | null {
  const origin = request.headers.get("origin");
  if (origin && origin !== request.nextUrl.origin) {
    return jsonError("Solicitud no válida.", 403);
  }
  return null;
}

export async function parseJsonBody<T = unknown>(
  request: NextRequest | Request,
  options: { maxBytes?: number; allowEmpty?: boolean } = {},
): Promise<{ ok: true; data: T } | { ok: false; response: NextResponse }> {
  const maxBytes = options.maxBytes ?? 16_384;
  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return {
      ok: false,
      response: jsonError("La solicitud supera el tamaño máximo permitido.", 413),
    };
  }

  let rawText = "";
  try {
    rawText = await request.text();
  } catch {
    return {
      ok: false,
      response: jsonError("No se pudo leer el cuerpo de la solicitud.", 400),
    };
  }

  if (Buffer.byteLength(rawText, "utf8") > maxBytes) {
    return {
      ok: false,
      response: jsonError("La solicitud supera el tamaño máximo permitido.", 413),
    };
  }

  if (!rawText.trim()) {
    if (options.allowEmpty) {
      return { ok: true, data: {} as T };
    }
    return {
      ok: false,
      response: jsonError("El cuerpo de la solicitud no es JSON válido.", 400),
    };
  }

  try {
    const parsed = JSON.parse(rawText) as T;
    return { ok: true, data: parsed };
  } catch {
    return {
      ok: false,
      response: jsonError("El cuerpo de la solicitud no es JSON válido.", 400),
    };
  }
}
