import { NextRequest, NextResponse } from "next/server";
import { escapeHtml, safeHttpUrl } from "../../../../../lib/html-text";
import { assertSameOrigin, jsonError } from "../../../../../lib/security/http";
import { enforceRateLimit } from "../../../../../lib/security/rate-limit";
import { isUuid } from "../../../../../lib/security/validators";
import { canManageFinances } from "../../../../../lib/studio-finance";
import { createClient } from "../../../../../lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function money(minor: number, currency: string) {
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: currency || "COP",
    maximumFractionDigits: 0,
  }).format((minor || 0) / 100);
}

export async function POST(request: NextRequest, context: { params: Promise<{ paymentId: string }> }) {
  const originError = assertSameOrigin(request);
  if (originError) return originError;

  const { paymentId } = await context.params;
  if (!isUuid(paymentId)) return jsonError("Cuota no válida.", 400);

  const resendKey = process.env.RESEND_API_KEY;
  const from = process.env.REMINDERS_FROM_EMAIL;
  if (!resendKey || !from) return jsonError("El envío de correos no está configurado.", 500);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return jsonError("No autorizado.", 401);

  const rateLimited = await enforceRateLimit(request, {
    keyPrefix: "payments:send-reminder",
    limit: 20,
    windowMs: 60_000,
    identifier: user.id,
  });
  if (rateLimited) return rateLimited;

  const { data: payment, error } = await supabase
    .from("payments")
    .select(
      "id, studio_id, contract_id, concept, amount_minor, currency, status, due_date, payment_link, contracts(title, person_id, people(display_name, email))",
    )
    .eq("id", paymentId)
    .maybeSingle();
  if (error) {
    console.error("No se pudo leer la cuota para el recordatorio.", error.code ?? error.message);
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
    return jsonError("No tienes permiso para enviar recordatorios.", 403);
  }

  const contractsRaw = (payment as { contracts?: unknown }).contracts;
  const contract = (Array.isArray(contractsRaw) ? contractsRaw[0] : contractsRaw) as
    { title?: string; people?: unknown } | null | undefined;
  const peopleRaw = contract?.people;
  const person = (Array.isArray(peopleRaw) ? peopleRaw[0] : peopleRaw) as
    { display_name?: string; email?: string } | null | undefined;
  const to = person?.email;
  if (!to) return jsonError("La persona asociada no tiene correo electrónico.", 400);

  const concept = escapeHtml(String(payment.concept ?? ""));
  const title = escapeHtml(String(contract?.title ?? "Contrato"));
  const name = escapeHtml(String(person?.display_name ?? ""));
  const due = escapeHtml(String(payment.due_date ?? ""));
  const payUrl = safeHttpUrl(typeof payment.payment_link === "string" ? payment.payment_link : "");
  const subject = `Recordatorio de pago: ${payment.concept} - ${contract?.title ?? "Contrato"}`;
  const payLinkHtml = payUrl ? `<p><a href="${escapeHtml(payUrl)}">Pagar ahora</a></p>` : "";
  const html = `
    <div style="font-family:Arial,sans-serif;line-height:1.5;color:#111">
      <h2>Recordatorio de pago</h2>
      <p>Hola${name ? ` ${name}` : ""},</p>
      <p>Te recordamos la cuota <strong>${concept}</strong> del contrato <strong>${title}</strong>.</p>
      <p><strong>Valor:</strong> ${escapeHtml(money(payment.amount_minor, payment.currency))}<br/>
      <strong>Vence:</strong> ${due}</p>
      ${payLinkHtml}
      <p>Si ya realizaste el pago, puedes ignorar este mensaje.</p>
    </div>`;

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to, subject, html }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    console.error("El proveedor de correo rechazó el recordatorio.", {
      status: res.status,
      studioId: payment.studio_id,
    });
    return jsonError("No se pudo enviar el correo.", 502);
  }

  await supabase
    .from("payments")
    .update({ reminder_sent_at: new Date().toISOString() })
    .eq("id", payment.id)
    .eq("studio_id", payment.studio_id);
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } });
}
