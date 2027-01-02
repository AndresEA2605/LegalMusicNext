import { NextRequest, NextResponse } from "next/server";
import { captureServerException } from "../../../../lib/observability/error-capture";
import { logServerEvent } from "../../../../lib/observability/logger";
import { jsonError, parseJsonBody } from "../../../../lib/security/http";
import { enforceRateLimit } from "../../../../lib/security/rate-limit";
import { parseMercadoPagoWebhookInput, verifyMercadoPagoWebhookSignature } from "../../../../lib/security/validators";
import { createAdminClient } from "../../../../lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type MpPayment = {
  id?: string | number;
  status?: string;
  external_reference?: string;
  transaction_amount?: number;
  currency_id?: string;
};

type IntegrationRow = {
  studio_id: string;
  config?: { access_token?: string; mp_user_id?: string | number | null };
};

type WebhookStatus = "received" | "processed" | "failed" | "ignored";

function ignored(extra?: Record<string, unknown>) {
  return NextResponse.json({ ok: true, ignored: true, ...extra });
}

async function fetchMpPayment(paymentId: string, token: string): Promise<MpPayment | null> {
  try {
    const res = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    return (await res.json().catch(() => null)) as MpPayment | null;
  } catch {
    return null;
  }
}

function amountsMatch(charged: number | undefined, minor: number): boolean {
  if (!Number.isFinite(charged) || !Number.isFinite(minor)) return false;
  return Math.abs(Math.round(Number(charged) * 100) - minor) <= 1;
}

async function finalizeWebhookEvent(
  admin: ReturnType<typeof createAdminClient>,
  externalEventId: string,
  update: { studioId?: string | null; status: WebhookStatus; errorCode?: string | null },
) {
  const { error } = await admin
    .from("webhook_events")
    .update({
      studio_id: update.studioId ?? null,
      status: update.status,
      processed_at: new Date().toISOString(),
      error_code: update.errorCode ? update.errorCode.slice(0, 80) : null,
    })
    .eq("provider", "mercadopago")
    .eq("external_event_id", externalEventId);

  if (error) {
    console.error("Failed to update MercadoPago webhook_events state:", error.code ?? error.message);
  }
}

export async function POST(request: NextRequest) {
  const rateLimited = await enforceRateLimit(request, {
    keyPrefix: "webhook:mercadopago",
    limit: 180,
    windowMs: 60_000,
  });
  if (rateLimited) return rateLimited;

  const bodyResult = await parseJsonBody(request, { maxBytes: 64 * 1024, allowEmpty: true });
  if (!bodyResult.ok) return bodyResult.response;

  const parsed = parseMercadoPagoWebhookInput(bodyResult.data, request.nextUrl.searchParams);
  if (parsed.kind === "ignore") return ignored();
  if (parsed.kind === "invalid") return jsonError(parsed.error, 400);

  const signatureStatus = verifyMercadoPagoWebhookSignature({
    secret: process.env.MERCADOPAGO_WEBHOOK_SECRET,
    xSignature: request.headers.get("x-signature"),
    xRequestId: request.headers.get("x-request-id"),
    dataId: parsed.paymentId,
  });
  if (signatureStatus === "unconfigured") {
    logServerEvent({
      level: "error",
      route: "/api/webhooks/mercadopago",
      action: "webhook_unconfigured",
      statusCode: 503,
    });
    return jsonError("El webhook de Mercado Pago no está configurado en el servidor.", 503);
  }
  if (signatureStatus === "invalid") {
    logServerEvent({
      level: "warn",
      route: "/api/webhooks/mercadopago",
      action: "webhook_signature_invalid",
      statusCode: 401,
    });
    return jsonError("Firma inválida.", 401);
  }

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    console.error("Webhook de Mercado Pago sin cliente administrativo.");
    return jsonError("El servidor no puede conciliar pagos.", 503);
  }

  const { data: existingEvent, error: lookupEventError } = await admin
    .from("webhook_events")
    .select("status")
    .eq("provider", "mercadopago")
    .eq("external_event_id", parsed.externalEventId)
    .maybeSingle();

  if (lookupEventError) {
    console.error("Failed to inspect MercadoPago webhook_events:", lookupEventError.code ?? lookupEventError.message);
    return jsonError("No se pudo conciliar el pago.", 500);
  }

  if (existingEvent) {
    if (existingEvent.status === "failed") {
      await admin
        .from("webhook_events")
        .update({ status: "received", error_code: null, processed_at: null })
        .eq("provider", "mercadopago")
        .eq("external_event_id", parsed.externalEventId);
    } else {
      return NextResponse.json({ ok: true, deduplicated: true });
    }
  } else {
    const { error: insertEventError } = await admin.from("webhook_events").insert({
      provider: "mercadopago",
      external_event_id: parsed.externalEventId,
      status: "received",
    });
    if (insertEventError) {
      if (insertEventError.code === "23505") {
        return NextResponse.json({ ok: true, deduplicated: true });
      }
      console.error("Failed to record MercadoPago webhook_events:", insertEventError.code ?? insertEventError.message);
      return jsonError("No se pudo conciliar el pago.", 500);
    }
  }

  const { data: integrations, error: integrationError } = await admin
    .from("studio_integrations")
    .select("studio_id, config")
    .eq("provider", "mercadopago");
  if (integrationError) {
    console.error(
      "No se pudieron leer integraciones de Mercado Pago:",
      integrationError.code ?? integrationError.message,
    );
    await finalizeWebhookEvent(admin, parsed.externalEventId, {
      status: "failed",
      errorCode: "integration_lookup_failed",
    });
    return jsonError("No se pudo conciliar el pago.", 500);
  }

  const rows = (integrations ?? []) as IntegrationRow[];
  const withUser = parsed.notifiedUserId
    ? rows.filter((row) => String(row.config?.mp_user_id ?? "") === parsed.notifiedUserId)
    : [];
  const manual = rows.filter((row) => row.config?.mp_user_id == null || String(row.config.mp_user_id) === "");
  const candidates = withUser.length ? withUser : manual.length && parsed.notifiedUserId ? manual : rows;

  let verified: { studioId: string; payment: MpPayment } | null = null;
  for (const row of candidates) {
    const token = typeof row.config?.access_token === "string" ? row.config.access_token.trim() : "";
    if (!token) continue;
    const payment = await fetchMpPayment(parsed.paymentId, token);
    if (payment?.id != null) {
      verified = { studioId: row.studio_id, payment };
      break;
    }
  }
  if (!verified) {
    await finalizeWebhookEvent(admin, parsed.externalEventId, { status: "ignored", errorCode: "payment_not_found" });
    return ignored();
  }

  const externalRef = String(verified.payment.external_reference ?? "");
  if (!externalRef.startsWith("payment:") || String(verified.payment.status ?? "") !== "approved") {
    await finalizeWebhookEvent(admin, parsed.externalEventId, {
      studioId: verified.studioId,
      status: "ignored",
      errorCode: "not_approved_or_unlinked",
    });
    return ignored();
  }

  const localPaymentId = externalRef.slice("payment:".length);
  const { data: local, error: localError } = await admin
    .from("payments")
    .select("id, studio_id, amount_minor, currency, status")
    .eq("id", localPaymentId)
    .eq("studio_id", verified.studioId)
    .maybeSingle();
  if (localError) {
    console.error("No se pudo leer la cuota local del webhook:", localError.code ?? localError.message);
    await finalizeWebhookEvent(admin, parsed.externalEventId, {
      studioId: verified.studioId,
      status: "failed",
      errorCode: "local_payment_lookup_failed",
    });
    return jsonError("No se pudo conciliar el pago.", 500);
  }
  if (!local || local.status === "paid") {
    await finalizeWebhookEvent(admin, parsed.externalEventId, {
      studioId: verified.studioId,
      status: local?.status === "paid" ? "processed" : "ignored",
      errorCode: local ? "already_paid" : "local_payment_missing",
    });
    return ignored();
  }

  const currency = String(verified.payment.currency_id ?? "").toUpperCase();
  const expectedCurrency = String(local.currency || "COP").toUpperCase();
  if (currency !== expectedCurrency || !amountsMatch(verified.payment.transaction_amount, Number(local.amount_minor))) {
    console.error("Webhook de Mercado Pago rechazado: monto o moneda no coinciden.", {
      studioId: verified.studioId,
      paymentId: local.id,
    });
    await finalizeWebhookEvent(admin, parsed.externalEventId, {
      studioId: verified.studioId,
      status: "failed",
      errorCode: "amount_or_currency_mismatch",
    });
    return ignored();
  }

  const { error: updateError } = await admin
    .from("payments")
    .update({
      status: "paid",
      paid_at: new Date().toISOString(),
      payment_reference: String(verified.payment.id ?? parsed.paymentId),
    })
    .eq("id", local.id)
    .eq("studio_id", verified.studioId)
    .neq("status", "paid");
  if (updateError) {
    await captureServerException(updateError, {
      route: "/api/webhooks/mercadopago",
      action: "payment_update_failed",
      studioId: verified.studioId,
      digest: updateError.code,
    });
    await finalizeWebhookEvent(admin, parsed.externalEventId, {
      studioId: verified.studioId,
      status: "failed",
      errorCode: "payment_update_failed",
    });
    return jsonError("No se pudo conciliar el pago.", 500);
  }

  await finalizeWebhookEvent(admin, parsed.externalEventId, {
    studioId: verified.studioId,
    status: "processed",
  });
  logServerEvent({
    level: "info",
    route: "/api/webhooks/mercadopago",
    action: "payment_reconciled",
    studioId: verified.studioId,
    statusCode: 200,
    meta: { localPaymentId: local.id },
  });
  return NextResponse.json({ ok: true });
}
