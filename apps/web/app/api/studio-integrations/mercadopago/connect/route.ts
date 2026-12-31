import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { mercadoPagoStateSecret, signMercadoPagoState } from "../../../../../lib/mercadopago-state";
import { createClient } from "../../../../../lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const studioId = request.nextUrl.searchParams.get("studioId") ?? "";
  if (!studioId) return NextResponse.json({ error: "studioId requerido" }, { status: 400 });

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL("/access", request.url));

  const { data: membership } = await supabase.from("studio_memberships")
    .select("role").eq("studio_id", studioId).eq("user_id", user.id).maybeSingle();
  const role = (membership as { role?: string } | null)?.role;
  if (!role || !["owner", "admin"].includes(role)) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  const clientId = process.env.MERCADOPAGO_CLIENT_ID;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : request.nextUrl.origin);
  const redirectUri = process.env.MERCADOPAGO_REDIRECT_URI || `${appUrl}/api/studio-integrations/mercadopago/callback`;
  if (!clientId) return NextResponse.json({ error: "MERCADOPAGO_CLIENT_ID no está configurado." }, { status: 500 });

  const secret = mercadoPagoStateSecret();
  if (!secret) return NextResponse.json({ error: "Falta una clave de servidor para firmar la conexión con Mercado Pago." }, { status: 500 });
  const nonce = randomBytes(16).toString("hex");
  const payload = `${studioId}.${nonce}`;
  const state = `${payload}.${signMercadoPagoState(payload, secret)}`;

  const url = new URL("https://auth.mercadopago.com/authorization");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("platform_id", "mp");
  url.searchParams.set("state", state);
  url.searchParams.set("redirect_uri", redirectUri);
  return NextResponse.redirect(url.toString());
}
