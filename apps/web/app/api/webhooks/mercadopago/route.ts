import { createHmac, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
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

function ignored() {
  return NextResponse.json({ ok: true, ignored: true });
}

function verifySignature(request: NextRequest, dataId: string): boolean {
  const secret = process.env.MERCADOPAGO_WEBHOOK_SECRET?.trim();
  if (!secret) return true;
  const header = request.headers.get("x-signature") ?? "";
  const requestId = request.headers.get("x-request-id") ?? "";
  const parts = new Map(header.split(",").map((part) => {
    const [key, ...rest] = part.split("=");
    return [key?.trim() ?? "", rest.join("=").trim()] as const;
  }));
  const ts = parts.get("ts");
  const v1 = parts.get("v1");
  if (!ts || !v1) return false;
  const manifest = `id:${dataId.toLowerCase()};request-id:${requestId};ts:${ts};`;
  const expected = createHmac("sha256", secret).update(manifest).digest("hex");
  const left = Buffer.from(expected);
  const right = Buffer.from(v1);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

async function fetchMpPayment(paymentId: string, token: string): Promise<MpPayment | null> {
  const res = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) return null;
  return await res.json().catch(() => null) as MpPayment | null;
}

function amountsMatch(charged: number | undefined, minor: number): boolean {
  if (!Number.isFinite(charged) || !Number.isFinite(minor)) return false;
  return Math.abs(Math.round(Number(charged) * 100) - minor) <= 1;
}

export async function POST(request: NextRequest) {
  let body: { type?: string; topic?: string; user_id?: string | number; data?: { id?: string | number } } = {};
  try { body = await request.json(); } catch { /* Mercado Pago a veces avisa solo por query. */ }

  const type = body.type ?? body.topic ?? request.nextUrl.searchParams.get("type") ?? request.nextUrl.searchParams.get("topic");
  const paymentId = String(body.data?.id ?? request.nextUrl.searchParams.get("data.id") ?? request.nextUrl.searchParams.get("id") ?? "");
  if (type !== "payment" || !paymentId) return ignored();
  if (!verifySignature(request, paymentId)) {
    return NextResponse.json({ error: "Firma inválida." }, { status: 401 });
  }

  let admin;
  try {
    admin = createAdminClient();
  } catch (cause) {
    console.error("Webhook de Mercado Pago sin cliente administrativo.", cause);
    return NextResponse.json({ error: "El servidor no puede conciliar pagos." }, { status: 503 });
  }

  const { data: integrations, error: integrationError } = await admin
    .from("studio_integrations")
    .select("studio_id, config")
    .eq("provider", "mercadopago");
  if (integrationError) {
    console.error("No se pudieron leer integraciones de Mercado Pago.", integrationError);
    return NextResponse.json({ error: "No se pudo conciliar el pago." }, { status: 500 });
  }

  const rows = (integrations ?? []) as IntegrationRow[];
  const notifiedUser = body.user_id != null ? String(body.user_id) : "";
  const withUser = notifiedUser
    ? rows.filter((row) => String(row.config?.mp_user_id ?? "") === notifiedUser)
    : [];
  const manual = rows.filter((row) => row.config?.mp_user_id == null || String(row.config.mp_user_id) === "");
  const candidates = withUser.length ? withUser : manual.length && notifiedUser ? manual : rows;

  let verified: { studioId: string; payment: MpPayment } | null = null;
  for (const row of candidates) {
    const token = typeof row.config?.access_token === "string" ? row.config.access_token.trim() : "";
    if (!token) continue;
    const payment = await fetchMpPayment(paymentId, token);
    if (payment?.id != null) {
      verified = { studioId: row.studio_id, payment };
      break;
    }
  }
  if (!verified) return ignored();

  const externalRef = String(verified.payment.external_reference ?? "");
  if (!externalRef.startsWith("payment:")) return ignored();
  if (String(verified.payment.status ?? "") !== "approved") return ignored();

  const localPaymentId = externalRef.slice("payment:".length);
  const { data: local, error: localError } = await admin
    .from("payments")
    .select("id, studio_id, amount_minor, currency, status")
    .eq("id", localPaymentId)
    .eq("studio_id", verified.studioId)
    .maybeSingle();
  if (localError) {
    console.error("No se pudo leer la cuota local del webhook.", localError);
    return NextResponse.json({ error: "No se pudo conciliar el pago." }, { status: 500 });
  }
  if (!local || local.status === "paid") return ignored();

  const currency = String(verified.payment.currency_id ?? "").toUpperCase();
  const expectedCurrency = String(local.currency || "COP").toUpperCase();
  if (currency !== expectedCurrency || !amountsMatch(verified.payment.transaction_amount, Number(local.amount_minor))) {
    console.error("Webhook de Mercado Pago rechazado: monto o moneda no coinciden.", { studioId: verified.studioId, paymentId: local.id });
    return ignored();
  }

  const { error: updateError } = await admin.from("payments")
    .update({ status: "paid", paid_at: new Date().toISOString(), payment_reference: String(verified.payment.id ?? paymentId) })
    .eq("id", local.id)
    .eq("studio_id", verified.studioId)
    .neq("status", "paid");
  if (updateError) {
    console.error("No se pudo marcar la cuota como pagada.", updateError);
    return NextResponse.json({ error: "No se pudo conciliar el pago." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
