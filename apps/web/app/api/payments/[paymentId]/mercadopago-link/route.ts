import { NextRequest, NextResponse } from "next/server";
import { captureServerException } from "../../../../../lib/observability/error-capture";
import { logServerEvent } from "../../../../../lib/observability/logger";
import { assertSameOrigin, jsonError } from "../../../../../lib/security/http";
import { enforceRateLimit } from "../../../../../lib/security/rate-limit";
import { isUuid } from "../../../../../lib/security/validators";
import { canManageFinances } from "../../../../../lib/studio-finance";
import { createAdminClient } from "../../../../../lib/supabase/admin";
import { createClient } from "../../../../../lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, context: { params: Promise<{ paymentId: string }> }) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const { paymentId } = await context.params;
  if (!isUuid(paymentId)) return jsonError("Cuota no válida.", 400);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return jsonError("No autorizado.", 401);

  const rateLimited = await enforceRateLimit(request, {
    keyPrefix: "payments:mercadopago-link",
    limit: 20,
    windowMs: 60_000,
    identifier: user.id,
  });
  if (rateLimited) return rateLimited;

  const { data: payment, error } = await supabase
    .from("payments")
    .select(
      "id, studio_id, contract_id, concept, amount_minor, currency, status, due_date, contracts(title, person_id, people(display_name))",
    )
    .eq("id", paymentId)
    .maybeSingle();
  if (error) {
    console.error("No se pudo leer la cuota para el link de pago.", error.code ?? error.message);
    return jsonError("No se pudo consultar la cuota.", 400);
  }
  if (!payment) return jsonError("Cuota no encontrada.", 404);

  const { data: membership } = await supabase
    .from("studio_memberships")
    .select("role")
    .eq("studio_id", payment.studio_id)
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle();
  const role = (membership as { role?: string } | null)?.role;
  if (!canManageFinances(role)) {
    return jsonError("No tienes permiso para generar links de pago.", 403);
  }

  if (payment.status === "paid" || payment.status === "cancelled") {
    return jsonError("La cuota ya no está pendiente.", 400);
  }

  let studioToken = "";
  try {
    const admin = createAdminClient();
    const { data: adminRow } = await admin
      .from("studio_integrations")
      .select("config")
      .eq("studio_id", payment.studio_id)
      .eq("provider", "mercadopago")
      .maybeSingle();
    const cfg = (adminRow as { config?: Record<string, unknown> } | null)?.config;
    studioToken = typeof cfg?.access_token === "string" ? cfg.access_token.trim() : "";
  } catch {
    console.error("No se pudo leer el token de Mercado Pago del estudio.");
  }
  if (!studioToken) {
    return jsonError(
      "Configura el Access Token de Mercado Pago de este estudio en Opciones > Integraciones, o pega un link de pago manual.",
      400,
    );
  }

  const contractsRaw = (payment as { contracts?: unknown }).contracts;
  const contract = (Array.isArray(contractsRaw) ? contractsRaw[0] : contractsRaw) as
    { title?: string; people?: unknown } | null | undefined;
  const peopleRaw = contract?.people;
  const person = (Array.isArray(peopleRaw) ? peopleRaw[0] : peopleRaw) as { display_name?: string } | null | undefined;
  const title = `Cuota: ${payment.concept} - ${contract?.title ?? "Contrato"}`;
  const unitPrice = Number(payment.amount_minor) / 100;
  const appUrl =
    process.env.NEXT_PUBLIC_APP_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : "http://localhost:3000");

  const prefRes = await fetch("https://api.mercadopago.com/checkout/preferences", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${studioToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      items: [
        {
          id: payment.id,
          title: title.slice(0, 256),
          quantity: 1,
          unit_price: unitPrice,
          currency_id: payment.currency || "COP",
        },
      ],
      external_reference: `payment:${payment.id}`,
      statement_descriptor: "LEGALMUSIC",
      back_urls: {
        success: `${appUrl}/contracts`,
        failure: `${appUrl}/contracts`,
        pending: `${appUrl}/contracts`,
      },
      auto_return: "approved",
      metadata: {
        payment_id: payment.id,
        studio_id: payment.studio_id,
        contract_title: contract?.title ?? null,
        person_name: person?.display_name ?? null,
      },
    }),
    signal: AbortSignal.timeout(15_000),
  });

  const pref = (await prefRes.json().catch(() => ({}))) as {
    id?: string | number;
    init_point?: string;
    sandbox_init_point?: string;
  };
  if (!prefRes.ok) {
    logServerEvent({
      level: "warn",
      route: "/api/payments/[paymentId]/mercadopago-link",
      action: "mercadopago_preference_rejected",
      studioId: payment.studio_id,
      userId: user.id,
      statusCode: prefRes.status,
    });
    return jsonError("Mercado Pago no pudo crear el link de pago.", 502);
  }

  const useSandbox = process.env.MERCADOPAGO_ENV !== "production";
  const link = useSandbox ? pref.sandbox_init_point || pref.init_point : pref.init_point || pref.sandbox_init_point;
  const reference = String(pref.id ?? "");

  const { error: updateError } = await supabase
    .from("payments")
    .update({ payment_link: link, payment_reference: reference })
    .eq("id", payment.id)
    .eq("studio_id", payment.studio_id);
  if (updateError) {
    await captureServerException(updateError, {
      route: "/api/payments/[paymentId]/mercadopago-link",
      action: "payment_link_save_failed",
      studioId: payment.studio_id,
      userId: user.id,
      digest: updateError.code,
    });
    return jsonError("No se pudo guardar el link de pago.", 400);
  }

  logServerEvent({
    level: "info",
    route: "/api/payments/[paymentId]/mercadopago-link",
    action: "payment_link_created",
    studioId: payment.studio_id,
    userId: user.id,
    statusCode: 200,
    meta: { paymentId: payment.id },
  });
  return NextResponse.json({ link, reference }, { headers: { "Cache-Control": "private, no-store" } });
}
