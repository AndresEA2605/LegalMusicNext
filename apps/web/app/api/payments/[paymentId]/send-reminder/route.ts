import { NextRequest, NextResponse } from "next/server";
import { createClient } from "../../../../../lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "private, no-store" } });
}

function money(minor: number, currency: string) {
  return new Intl.NumberFormat("es-CO", { style: "currency", currency: currency || "COP", maximumFractionDigits: 0 }).format((minor || 0) / 100);
}

export async function POST(_request: NextRequest, context: { params: Promise<{ paymentId: string }> }) {
  const { paymentId } = await context.params;
  const resendKey = process.env.RESEND_API_KEY;
  const from = process.env.REMINDERS_FROM_EMAIL;
  if (!resendKey) return jsonError("RESEND_API_KEY no está configurado.", 500);
  if (!from) return jsonError("REMINDERS_FROM_EMAIL no está configurado.", 500);

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return jsonError("No autorizado.", 401);

  const { data: payment, error } = await supabase
    .from("payments")
    .select("id, studio_id, contract_id, concept, amount_minor, currency, status, due_date, payment_link, contracts(title, person_id, people(display_name, email))")
    .eq("id", paymentId)
    .maybeSingle();
  if (error) return jsonError(error.message, 400);
  if (!payment) return jsonError("Cuota no encontrada.", 404);

  const { data: membership } = await supabase.from("studio_memberships")
    .select("role")
    .eq("studio_id", payment.studio_id)
    .eq("user_id", user.id)
    .maybeSingle();
  const role = (membership as { role?: string } | null)?.role;
  if (!role || !["owner", "admin", "manager"].includes(role)) {
    return jsonError("No tienes permiso para enviar recordatorios.", 403);
  }

  const contract = Array.isArray((payment as any).contracts) ? (payment as any).contracts[0] : (payment as any).contracts;
  const person = contract?.people ? (Array.isArray(contract.people) ? contract.people[0] : contract.people) : null;
  const to = person?.email;
  if (!to) return jsonError("La persona asociada no tiene correo electrónico.", 400);

  const subject = `Recordatorio de pago: ${payment.concept} - ${contract?.title ?? "Contrato"}`;
  const payLinkHtml = payment.payment_link ? `<p><a href="${payment.payment_link}">Pagar ahora</a></p>` : "";
  const html = `
    <div style="font-family:Arial,sans-serif;line-height:1.5;color:#111">
      <h2>Recordatorio de pago</h2>
      <p>Hola${person?.display_name ? ` ${person.display_name}` : ""},</p>
      <p>Te recordamos la cuota <strong>${payment.concept}</strong> del contrato <strong>${contract?.title ?? ""}</strong>.</p>
      <p><strong>Valor:</strong> ${money(payment.amount_minor, payment.currency)}<br/>
      <strong>Vence:</strong> ${payment.due_date}</p>
      ${payLinkHtml}
      <p>Si ya realizaste el pago, puedes ignorar este mensaje.</p>
    </div>`;

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Authorization": `Bearer ${resendKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to, subject, html }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return jsonError((data as any)?.message || "Resend no pudo enviar el correo.", 502);
  }

  await supabase.from("payments").update({ reminder_sent_at: new Date().toISOString() }).eq("id", payment.id).eq("studio_id", payment.studio_id);
  return NextResponse.json({ ok: true, id: (data as any)?.id ?? null }, { headers: { "Cache-Control": "private, no-store" } });
}
