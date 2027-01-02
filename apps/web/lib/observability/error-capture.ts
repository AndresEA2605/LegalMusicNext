import { logServerEvent, redactLogContext } from "./logger";

export type ParsedSentryDsn = {
  endpointUrl: string;
  publicKey: string;
  projectId: string;
};

export function parseSentryDsn(rawDsn: string | undefined): ParsedSentryDsn | null {
  const dsn = rawDsn?.trim() ?? "";
  if (!dsn) return null;
  try {
    const parsed = new URL(dsn);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    const publicKey = parsed.username;
    const projectId = parsed.pathname.replace(/^\/+/, "").split("/").filter(Boolean).pop() ?? "";
    if (!publicKey || !projectId) return null;
    const basePath = parsed.pathname.replace(/\/+$/, "").split("/").slice(0, -1).join("/");
    const endpointUrl = `${parsed.origin}${basePath}/api/${projectId}/store/`;
    return { endpointUrl, publicKey, projectId };
  } catch {
    return null;
  }
}

export function isErrorCaptureEnabled(): boolean {
  return parseSentryDsn(process.env.SENTRY_DSN) !== null;
}

export async function captureServerException(
  error: unknown,
  context: {
    route: string;
    action: string;
    studioId?: string | null;
    userId?: string | null;
    digest?: string;
    meta?: Record<string, unknown>;
  },
): Promise<void> {
  const message = error instanceof Error ? error.message : String(error ?? "Unknown error");
  const errorName = error instanceof Error ? error.name : "Error";
  const stack = error instanceof Error && error.stack ? error.stack.split("\n").slice(0, 8).join("\n") : undefined;

  logServerEvent({
    level: "error",
    route: context.route,
    action: context.action,
    studioId: context.studioId,
    userId: context.userId,
    code: context.digest,
    message,
    meta: context.meta,
  });

  const dsn = parseSentryDsn(process.env.SENTRY_DSN);
  if (!dsn) return;

  try {
    const tags: Record<string, string> = {
      route: context.route,
      action: context.action,
      runtime: process.env.NEXT_RUNTIME || "nodejs",
    };
    if (context.studioId) tags.studio_id = context.studioId;
    if (context.digest) tags.digest = context.digest;

    const payload = {
      platform: "javascript",
      level: "error",
      environment: process.env.VERCEL_ENV || process.env.NODE_ENV || "development",
      timestamp: Math.floor(Date.now() / 1000),
      exception: {
        values: [
          {
            type: errorName,
            value: message.slice(0, 500),
            ...(stack ? { stacktrace: { frames: [{ filename: context.route, function: stack.slice(0, 1200) }] } } : {}),
          },
        ],
      },
      tags,
      ...(context.userId ? { user: { id: context.userId } } : {}),
      extra: context.meta ? redactLogContext(context.meta) : undefined,
    };

    await fetch(dsn.endpointUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${dsn.publicKey}, sentry_client=legalmusic-web/0.1.0`,
      },
      body: JSON.stringify(payload),
      cache: "no-store",
      signal: AbortSignal.timeout(3_000),
    });
  } catch {
    // Never propagate observability transport errors into request handling.
  }
}
