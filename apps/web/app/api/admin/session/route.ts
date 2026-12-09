import { NextResponse } from "next/server";
import { getPlatformAdminSession, isPlatformAdminConfigured } from "../../../../lib/platform-admin";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!isPlatformAdminConfigured()) {
    return NextResponse.json(
      { error: "La consola de administración no está configurada en este entorno (falta PLATFORM_ADMIN_USER_IDS)." },
      { status: 503, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const { user, error, isPlatformAdmin } = await getPlatformAdminSession();
  if (error || !user) return NextResponse.json({ error: "Inicia sesión para continuar." }, { status: 401 });
  if (!isPlatformAdmin) return NextResponse.json({ error: "Esta cuenta no tiene acceso de plataforma." }, { status: 403 });
  return NextResponse.json({ userId: user.id }, { headers: { "Cache-Control": "private, no-store" } });
}
