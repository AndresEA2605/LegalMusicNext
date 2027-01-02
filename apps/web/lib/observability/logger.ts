export type LogLevel = "info" | "warn" | "error";

export type StructuredLogInput = {
  level: LogLevel;
  route: string;
  action: string;
  studioId?: string | null;
  userId?: string | null;
  statusCode?: number;
  code?: string;
  message?: string;
  meta?: Record<string, unknown>;
};

const SENSITIVE_KEY_PATTERN =
  /token|secret|password|authorization|cookie|email|phone|whatsapp|credential|key|signature|ciphertext/i;

function sanitizeValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    return value.length > 300 ? `${value.slice(0, 300)}...` : value;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (depth >= 2) return "[truncated]";
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeValue(item, depth + 1));
  }
  if (typeof value === "object") {
    return redactLogContext(value as Record<string, unknown>, depth + 1);
  }
  return String(value);
}

export function redactLogContext(context: Record<string, unknown>, depth = 0): Record<string, unknown> {
  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(context)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      sanitized[key] = "[REDACTED]";
    } else {
      sanitized[key] = sanitizeValue(value, depth);
    }
  }
  return sanitized;
}

export function formatStructuredLog(input: StructuredLogInput): Record<string, unknown> {
  const entry: Record<string, unknown> = {
    timestamp: new Date().toISOString(),
    level: input.level,
    route: input.route,
    action: input.action,
  };
  if (input.studioId) entry.studioId = input.studioId;
  if (input.userId) entry.userId = input.userId;
  if (typeof input.statusCode === "number") entry.statusCode = input.statusCode;
  if (input.code) entry.code = input.code;
  if (input.message) entry.message = input.message.slice(0, 300);
  if (input.meta && Object.keys(input.meta).length > 0) {
    entry.meta = redactLogContext(input.meta);
  }
  return entry;
}

export function logServerEvent(input: StructuredLogInput): void {
  const payload = JSON.stringify(formatStructuredLog(input));
  if (input.level === "error") {
    console.error(payload);
  } else if (input.level === "warn") {
    console.warn(payload);
  } else {
    console.info(payload);
  }
}
