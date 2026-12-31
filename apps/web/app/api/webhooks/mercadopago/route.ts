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

export async function POST(request: NextRequest) {
  const accessToken = process.env.MERCADOPAGO_ACCESS_TOKEN;
  if (!accessToken) return NextResponse.json({ error: "MERCADOPAGO_ACCESS_TOKEN no configurado" }, { status: 500 });

  let body: any = {};
  try { body = await request.json(); } catch { /* ignore */ }

  const type = body?.type ?? body?.topic ?? request.nextUrl.searchParams.get("type");
  const paymentId = body?.data?.id ?? request.nextUrl.searchParams.get("data.id") ?? request.nextUrl.searchParams.get("id");
  if (type !== "payment" || !paymentId) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  // Verify by fetching the payment directly from Mercado Pago (source of truth).
  const mpRes = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(String(paymentId))}`, {
    headers: { "Authorization": `Bearer ${accessToken}` },
    cache: "no-store",
  });
  const mp = await mpRes.json().catch(() => null) as any;
  if (!mpRes.ok || !mp) {
    return NextResponse.json({ error: "No se pudo verificar el pago en Mercado Pago" }, { status: 502 });
  }

  const externalRef = String(mp.external_reference ?? "");
  if (!externalRef.startsWith("payment:")) {
    return NextResponse.json({ ok: true, ignored: true, reason: "external_reference no coincide" });
  }
  const localPaymentId = externalRef.slice("payment:".length);
  const status = String(mp.status ?? "");

  if (status !== "approved") {
    return NextResponse.json({ ok: true, ignored: true, status });
  }

  // Update using service role (webhook has no user session). Fall back to anon+RPC-less direct update is not possible.
  const admin = getAdminClient();
  if (!admin) {
    return NextResponse.json({ error: "Falta SUPABASE_SERVICE_ROLE_KEY para conciliar pagos automáticamente." }, { status: 500 });
  }

  const { error } = await admin.from("payments")
    .update({ status: "paid", paid_at: new Date().toISOString(), payment_reference: String(mp.id ?? paymentId) })
    .eq("id", localPaymentId)
    .neq("status", "paid");

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, paymentId: localPaymentId, mpStatus: status });
}
