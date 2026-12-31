import { NextRequest, NextResponse } from "next/server";
import { createHmac } from "crypto";
import { createClient } from "../../../../../lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function sign(value: string, secret: string) {
  return createHmac("sha256", secret).update(value).digest("hex");
}

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code") ?? "";
  const state = request.nextUrl.searchParams.get("state") ?? "";
  const error = request.nextUrl.searchParams.get("error");

  const appUrl = process.env.NEXT_PUBLIC_APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : request.nextUrl.origin);
  const back = (ok: boolean, msg: string) => NextResponse.redirect(`${appUrl}/profile?mp=${ok ? "ok" : "error"}&msg=${encodeURIComponent(msg)}#profile-integrations`);

  if (error) return back(false, "Conexión cancelada en Mercado Pago.");
  if (!code || !state) return back(false, "Respuesta inválida de Mercado Pago.");

  const parts = state.split(".");
  if (parts.length !== 3) return back(false, "Estado inválido.");
  const [studioId, nonce, sig] = parts;
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.AUDIO_SHARE_ENCRYPTION_KEY || process.env.MERCADOPAGO_CLIENT_ID || "";
  if (sign(`${studioId}.${nonce}`, secret) !== sig) return back(false, "Estado de seguridad inválido.");

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL("/auth?next=/profile", request.url));

  const { data: membership } = await supabase.from("studio_memberships")
    .select("role").eq("studio_id", studioId).eq("user_id", user.id).maybeSingle();
  const role = (membership as { role?: string } | null)?.role;
  if (!role || !["owner", "admin"].includes(role)) return back(false, "Sin permiso para conectar este estudio.");

  const clientId = process.env.MERCADOPAGO_CLIENT_ID;
  const clientSecret = process.env.MERCADOPAGO_CLIENT_SECRET;
  const redirectUri = process.env.MERCADOPAGO_REDIRECT_URI || `${appUrl}/api/studio-integrations/mercadopago/callback`;
  if (!clientId || !clientSecret) return back(false, "Falta configurar MERCADOPAGO_CLIENT_ID/SECRET en el servidor.");

  const tokenRes = await fetch("https://api.mercadopago.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Accept": "application/json" },
    body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code, grant_type: "authorization_code", redirect_uri: redirectUri, test_token: process.env.MERCADOPAGO_ENV !== "production" }),
  });
  const tokenData = await tokenRes.json().catch(() => ({})) as any;
  if (!tokenRes.ok || !tokenData?.access_token) {
    return back(false, tokenData?.message || "Mercado Pago no autorizó la conexión.");
  }

  const { error: upsertError } = await supabase.from("studio_integrations").upsert({
    studio_id: studioId,
    provider: "mercadopago",
    config: {
      access_token: tokenData.access_token,
      refresh_token: tokenData.refresh_token ?? null,
      mp_user_id: tokenData.user_id ?? null,
      scope: tokenData.scope ?? null,
      expires_in: tokenData.expires_in ?? null,
      connected_at: new Date().toISOString(),
      mode: process.env.MERCADOPAGO_ENV === "production" ? "production" : "sandbox",
    },
    updated_at: new Date().toISOString(),
  }, { onConflict: "studio_id,provider" });
  if (upsertError) return back(false, upsertError.message);

  return back(true, "Mercado Pago conectado. Ya puedes generar links automáticos para este estudio.");
}
