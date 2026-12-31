import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function fetchMpPayment(paymentId: string, token: string) {
  const res = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(String(paymentId))}`, {
    headers: { "Authorization": `Bearer ${token}` },
    cache: "no-store",
  });
  const data = await res.json().catch(() => null) as any;
  return { ok: res.ok, data };
}

export async function POST(request: NextRequest) {
  let body: any = {};
  try { body = await request.json(); } catch { /* ignore */ }

  const type = body?.type ?? body?.topic ?? request.nextUrl.searchParams.get("type");
  const paymentId = body?.data?.id ?? request.nextUrl.searchParams.get("data.id") ?? request.nextUrl.searchParams.get("id");
  if (type !== "payment" || !paymentId) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  const admin = getAdminClient();
  if (!admin) {
    return NextResponse.json({ error: "Falta SUPABASE_SERVICE_ROLE_KEY para conciliar pagos automáticamente." }, { status: 500 });
  }

  // Try global token first, then per-studio tokens (multi-tenant).
  const tokens: string[] = [];
  const global = process.env.MERCADOPAGO_ACCESS_TOKEN?.trim();
  if (global) tokens.push(global);
  const { data: integrations } = await admin.from("studio_integrations").select("config").eq("provider", "mercadopago");
  for (const row of (integrations ?? []) as Array<{ config?: Record<string, unknown> }>) {
    const t = typeof row.config?.access_token === "string" ? row.config.access_token.trim() : "";
    if (t && !tokens.includes(t)) tokens.push(t);
  }

  let mp: any = null;
  for (const token of tokens) {
    const r = await fetchMpPayment(String(paymentId), token);
    if (r.ok && r.data) { mp = r.data; break; }
  }
  if (!mp) return NextResponse.json({ error: "No se pudo verificar el pago en Mercado Pago" }, { status: 502 });

  const externalRef = String(mp.external_reference ?? "");
  if (!externalRef.startsWith("payment:")) {
    return NextResponse.json({ ok: true, ignored: true, reason: "external_reference no coincide" });
  }
  const localPaymentId = externalRef.slice("payment:".length);
  const status = String(mp.status ?? "");
  if (status !== "approved") {
    return NextResponse.json({ ok: true, ignored: true, status });
  }

  const { error } = await admin.from("payments")
    .update({ status: "paid", paid_at: new Date().toISOString(), payment_reference: String(mp.id ?? paymentId) })
    .eq("id", localPaymentId)
    .neq("status", "paid");

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, paymentId: localPaymentId, mpStatus: status });
}
