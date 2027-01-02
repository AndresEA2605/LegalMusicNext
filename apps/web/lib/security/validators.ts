import { createHmac, timingSafeEqual } from "node:crypto";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,29}$/;
const MP_PAYMENT_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;
const STUDIO_ROLES = new Set(["owner", "admin", "production", "finance", "technical", "viewer"]);
const MEMBERSHIP_STATUSES = new Set(["active", "suspended"]);

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function validateUsernameLoginInput(
  body: unknown,
): { ok: true; username: string; password: string } | { ok: false } {
  if (!isRecord(body)) return { ok: false };
  const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!USERNAME_PATTERN.test(username) || password.length < 1 || password.length > 256) {
    return { ok: false };
  }
  return { ok: true, username, password };
}

export function validateAudioShareLinkInput(
  body: unknown,
): { ok: true; studioId: string; workId: string } | { ok: false; error: string } {
  if (!isRecord(body) || !isUuid(body.studioId) || !isUuid(body.workId)) {
    return { ok: false, error: "El estudio o la obra no son válidos." };
  }
  return { ok: true, studioId: body.studioId, workId: body.workId };
}

export function validateArtistMetricsTarget(
  studioId: unknown,
  personId: unknown,
): { studioId: string; personId: string } | null {
  if (!isUuid(studioId) || !isUuid(personId)) return null;
  return { studioId, personId };
}

export function validateAdminAccountStatusBody(
  body: unknown,
): { ok: true; status: "active" | "suspended" } | { ok: false; error: string } {
  if (!isRecord(body) || (body.status !== "active" && body.status !== "suspended")) {
    return { ok: false, error: "El estado de cuenta no es válido." };
  }
  return { ok: true, status: body.status };
}

export function validateAdminMembershipBody(
  body: unknown,
): { ok: true; updates: { role?: string; status?: string } } | { ok: false; error: string } {
  if (!isRecord(body)) {
    return { ok: false, error: "Los cambios de permiso no son válidos." };
  }
  const updates: { role?: string; status?: string } = {};
  if ("role" in body) {
    if (typeof body.role !== "string" || !STUDIO_ROLES.has(body.role)) {
      return { ok: false, error: "El rol indicado no es válido." };
    }
    updates.role = body.role;
  }
  if ("status" in body) {
    if (typeof body.status !== "string" || !MEMBERSHIP_STATUSES.has(body.status)) {
      return { ok: false, error: "El estado indicado no es válido." };
    }
    updates.status = body.status;
  }
  if (!updates.role && !updates.status) {
    return { ok: false, error: "Indica al menos un rol o estado para actualizar." };
  }
  return { ok: true, updates };
}

export function validateAdminStudioNameBody(body: unknown): { ok: true; name: string } | { ok: false; error: string } {
  if (!isRecord(body) || typeof body.name !== "string") {
    return { ok: false, error: "El nombre del estudio no es válido." };
  }
  const name = body.name.trim();
  if (name.length < 1 || name.length > 120) {
    return { ok: false, error: "El nombre debe tener entre 1 y 120 caracteres." };
  }
  return { ok: true, name };
}

export function validateMercadoPagoTokenBody(
  body: unknown,
): { ok: true; studioId: string; accessToken: string } | { ok: false; error: string } {
  if (!isRecord(body) || !isUuid(body.studioId)) {
    return { ok: false, error: "studioId requerido." };
  }
  if (
    "accessToken" in body &&
    body.accessToken !== undefined &&
    body.accessToken !== null &&
    typeof body.accessToken !== "string"
  ) {
    return { ok: false, error: "El Access Token no es válido." };
  }
  const accessToken = typeof body.accessToken === "string" ? body.accessToken.trim() : "";
  if (accessToken.length > 512) {
    return { ok: false, error: "El Access Token excede la longitud máxima permitida." };
  }
  if (accessToken.length > 0 && accessToken.length < 20) {
    return { ok: false, error: "El Access Token no parece válido." };
  }
  return { ok: true, studioId: body.studioId, accessToken };
}

export type MercadoPagoSignatureStatus = "valid" | "invalid" | "unconfigured";

export function verifyMercadoPagoWebhookSignature(input: {
  secret: string | undefined;
  xSignature: string | null;
  xRequestId: string | null;
  dataId: string;
}): MercadoPagoSignatureStatus {
  const secret = input.secret?.trim() ?? "";
  if (!secret) return "unconfigured";
  if (!MP_PAYMENT_ID_PATTERN.test(input.dataId)) return "invalid";

  const header = input.xSignature ?? "";
  const requestId = input.xRequestId ?? "";
  const parts = new Map(
    header.split(",").map((part) => {
      const [key, ...rest] = part.split("=");
      return [key?.trim() ?? "", rest.join("=").trim()] as const;
    }),
  );

  const ts = parts.get("ts") ?? "";
  const v1 = parts.get("v1") ?? "";
  if (!/^\d{10,16}$/.test(ts) || !/^[0-9a-f]{64}$/i.test(v1)) {
    return "invalid";
  }

  const manifest = `id:${input.dataId.toLowerCase()};request-id:${requestId};ts:${ts};`;
  const expected = createHmac("sha256", secret).update(manifest).digest("hex");
  const left = Buffer.from(expected, "utf8");
  const right = Buffer.from(v1.toLowerCase(), "utf8");
  if (left.length !== right.length) return "invalid";
  return timingSafeEqual(left, right) ? "valid" : "invalid";
}

export type ParsedMercadoPagoWebhook =
  | {
      kind: "payment";
      paymentId: string;
      externalEventId: string;
      notifiedUserId: string;
    }
  | { kind: "ignore" }
  | { kind: "invalid"; error: string };

export function parseMercadoPagoWebhookInput(body: unknown, searchParams: URLSearchParams): ParsedMercadoPagoWebhook {
  if (body !== null && body !== undefined && !isRecord(body)) {
    return { kind: "invalid", error: "El cuerpo del webhook no es válido." };
  }

  const record = isRecord(body) ? body : {};
  const data = isRecord(record.data) ? record.data : {};
  const rawType =
    (typeof record.type === "string" ? record.type : null) ??
    (typeof record.topic === "string" ? record.topic : null) ??
    searchParams.get("type") ??
    searchParams.get("topic") ??
    "";

  const rawPaymentId =
    data.id !== undefined && data.id !== null
      ? String(data.id)
      : (searchParams.get("data.id") ?? searchParams.get("id") ?? "");
  const paymentId = rawPaymentId.trim();

  if (rawType !== "payment" || !paymentId) {
    return { kind: "ignore" };
  }
  if (!MP_PAYMENT_ID_PATTERN.test(paymentId)) {
    return { kind: "invalid", error: "El identificador del pago no es válido." };
  }

  const rawEventId =
    record.id !== undefined && record.id !== null && String(record.id).trim().length > 0
      ? String(record.id).trim().slice(0, 128)
      : "";
  const action = typeof record.action === "string" ? record.action.trim().slice(0, 64) : "notify";
  const externalEventId = rawEventId ? `event:${rawEventId}` : `payment:${paymentId}:${action || "notify"}`;

  const notifiedUserId =
    record.user_id !== undefined && record.user_id !== null ? String(record.user_id).trim().slice(0, 64) : "";

  return {
    kind: "payment",
    paymentId,
    externalEventId,
    notifiedUserId,
  };
}
