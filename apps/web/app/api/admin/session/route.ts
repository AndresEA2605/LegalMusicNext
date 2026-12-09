import { NextResponse } from "next/server";
import { getPlatformAdminSession } from "../../../../lib/platform-admin";

export const dynamic = "force-dynamic";

export async function GET() {
  const { user, error, isPlatformAdmin } = await getPlatformAdminSession();
  if (error || !user) return NextResponse.json({ error: "Inicia sesión para continuar." }, { status: 401 });
  if (!isPlatformAdmin) return NextResponse.json({ error: "Esta cuenta no tiene acceso de plataforma." }, { status: 403 });
  return NextResponse.json({ userId: user.id }, { headers: { "Cache-Control": "private, no-store" } });
}
