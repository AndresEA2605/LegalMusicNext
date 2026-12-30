import { NextResponse, type NextRequest } from "next/server";
import { getPlatformAdminSession, isPlatformAdminConfigured } from "../../../../lib/platform-admin";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const optionalCheck = request.nextUrl.searchParams.get("mode") === "check";
  const configured = isPlatformAdminConfigured();

  if (!configured) {
    if (optionalCheck) {
      return NextResponse.json(
        { configured: false, isPlatformAdmin: false },
        { status: 200, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    return NextResponse.json(
      { error: "La consola de administración no está configurada en este entorno (falta PLATFORM_ADMIN_USER_IDS)." },
      { status: 503, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const { user, error, isPlatformAdmin } = await getPlatformAdminSession();
  if (error || !user) return NextResponse.json({ error: "Inicia sesión para continuar." }, { status: 401 });
  if (!isPlatformAdmin) {
    if (optionalCheck) {
      return NextResponse.json(
        { userId: user.id, configured: true, isPlatformAdmin: false },
        { status: 200, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    return NextResponse.json({ error: "Esta cuenta no tiene acceso de plataforma." }, { status: 403 });
  }
  return NextResponse.json(
    { userId: user.id, configured: true, isPlatformAdmin: true },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
