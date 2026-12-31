import { NextRequest, NextResponse } from "next/server";
import { canManageFinances } from "../../../../../lib/studio-finance";
import { createAdminClient } from "../../../../../lib/supabase/admin";
import { createClient } from "../../../../../lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(_request: NextRequest, context: { params: Promise<{ paymentId: string }> }) {
  const { paymentId } = await context.params;

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return jsonError("No autorizado.", 401);

  const { data: payment, error } = await supabase
    .from("payments")
    .select("id, studio_id, contract_id, concept, amount_minor, currency, status, due_date, contracts(title, person_id, people(display_name))")
    .eq("id", paymentId)
    .maybeSingle();
  if (error) {
    console.error("No se pudo leer la cuota para el link de pago.", error);
    return jsonError("No se pudo consultar la cuota.", 400);
  }
  if (!payment) return jsonError("Cuota no encontrada.", 404);

  const { data: membership } = await supabase.from("studio_memberships")
    .select("role")
    .eq("studio_id", payment.studio_id)
    .eq("user_id", user.id)
    .maybeSingle();
  const role = (membership as { role?: string } | null)?.role;
  if (!canManageFinances(role)) {
    return jsonError("No tienes permiso para generar links de pago.", 403);
  }

  if (payment.status === "paid" || payment.status === "cancelled") {
    return jsonError("La cuota ya no está pendiente.", 400);
  }

  // Per-studio token first (money goes to the studio's own Mercado Pago account).
  // Fallback to global env only when explicitly configured.
  let accessToken: string | null = null;
  let studioToken = "";
  const { data: integration, error: integrationError } = await supabase
    .from("studio_integrations")
    .select("config")
    .eq("studio_id", payment.studio_id)
    .eq("provider", "mercadopago")
    .maybeSingle();
  // If table doesn't exist yet, fall through to manual-link message.
  if (!integrationError) {
    const cfg = (integration as { config?: Record<string, unknown> } | null)?.config;
    studioToken = typeof cfg?.access_token === "string" ? cfg.access_token.trim() : "";
  }
  if (!studioToken) {
    try {
      const admin = createAdminClient();
      const { data: adminRow } = await admin.from("studio_integrations").select("config").eq("studio_id", payment.studio_id).eq("provider", "mercadopago").maybeSingle();
      const cfg = (adminRow as { config?: Record<string, unknown> } | null)?.config;
      studioToken = typeof cfg?.access_token === "string" ? cfg.access_token.trim() : "";
    } catch (cause) {
      console.error("No se pudo leer el token de Mercado Pago del estudio.", cause);
    }
  }
  if (studioToken) { accessToken = studioToken; }
  // No global fallback: in multi-studio mode each studio must use its own Mercado Pago account.

  if (!accessToken) {
    return jsonError("Configura el Access Token de Mercado Pago de este estudio en Opciones > Integraciones, o pega un link de pago manual.", 400);
  }

  const contract = Array.isArray((payment as any).contracts) ? (payment as any).contracts[0] : (payment as any).contracts;
  const person = contract?.people ? (Array.isArray(contract.people) ? contract.people[0] : contract.people) : null;
  const title = `Cuota: ${payment.concept} - ${contract?.title ?? "Contrato"}`;
  const unitPrice = Number(payment.amount_minor) / 100;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");

  const prefRes = await fetch("https://api.mercadopago.com/checkout/preferences", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      items: [{ id: payment.id, title: title.slice(0, 256), quantity: 1, unit_price: unitPrice, currency_id: payment.currency || "COP" }],
      external_reference: `payment:${payment.id}`,
      statement_descriptor: "LEGALMUSIC",
      back_urls: {
        success: `${appUrl}/contracts`,
        failure: `${appUrl}/contracts`,
        pending: `${appUrl}/contracts`,
      },
      auto_return: "approved",
      metadata: { payment_id: payment.id, studio_id: payment.studio_id, contract_title: contract?.title ?? null, person_name: person?.display_name ?? null },
    }),
  });

  const pref = await prefRes.json().catch(() => ({}));
  if (!prefRes.ok) {
    console.error("Mercado Pago rechazó la preferencia de pago.", pref);
    return jsonError("Mercado Pago no pudo crear el link de pago.", 502);
  }

  const useSandbox = process.env.MERCADOPAGO_ENV !== "production";
  const link = useSandbox ? ((pref as any).sandbox_init_point || (pref as any).init_point) : ((pref as any).init_point || (pref as any).sandbox_init_point);
  const reference = String((pref as any).id ?? "");

  const { error: updateError } = await supabase.from("payments").update({ payment_link: link, payment_reference: reference }).eq("id", payment.id).eq("studio_id", payment.studio_id);
  if (updateError) {
    console.error("No se pudo guardar el link de pago.", updateError);
    return jsonError("No se pudo guardar el link de pago.", 400);
  }

  return NextResponse.json({ link, reference }, { headers: { "Cache-Control": "private, no-store" } });
}
