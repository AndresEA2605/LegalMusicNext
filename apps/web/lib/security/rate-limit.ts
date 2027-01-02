import "server-only";

import { NextResponse, type NextRequest } from "next/server";
import { getSharedRateLimitStore, type RateLimitDecision } from "./rate-limit-store";

export function getClientIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim() ?? "";
    if (first) return first.slice(0, 64);
  }
  const realIp = request.headers.get("x-real-ip")?.trim() ?? "";
  return realIp ? realIp.slice(0, 64) : "unknown";
}

function rateLimitHeaders(decision: RateLimitDecision): Record<string, string> {
  const retryAfterSec = Math.max(1, Math.ceil((decision.resetAt - Date.now()) / 1000));
  return {
    "Cache-Control": "private, no-store",
    "Retry-After": String(retryAfterSec),
    "X-Content-Type-Options": "nosniff",
    "X-RateLimit-Limit": String(decision.limit),
    "X-RateLimit-Remaining": String(decision.remaining),
    "X-RateLimit-Reset": String(Math.ceil(decision.resetAt / 1000)),
  };
}

export async function enforceRateLimit(
  request: NextRequest,
  options: {
    keyPrefix: string;
    limit: number;
    windowMs: number;
    identifier?: string;
    message?: string;
  },
): Promise<NextResponse | null> {
  const id = options.identifier ?? getClientIp(request);
  const store = getSharedRateLimitStore();
  const decision = await store.consume(`${options.keyPrefix}:${id}`, options.limit, options.windowMs);
  if (decision.allowed) return null;

  return NextResponse.json(
    { error: options.message ?? "Se hicieron demasiadas solicitudes. Espera un momento e inténtalo de nuevo." },
    {
      status: 429,
      headers: rateLimitHeaders(decision),
    },
  );
}
