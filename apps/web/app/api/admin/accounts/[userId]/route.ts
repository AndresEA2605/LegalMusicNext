import { NextResponse } from "next/server";
import { getPlatformAdminApiContext } from "../../../../../lib/platform-admin-api";
import { isPlatformAdminUserId } from "../../../../../lib/platform-admin";

export const dynamic = "force-dynamic";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function PATCH(request: Request, { params }: { params: Promise<{ userId: string }> }) {
  const context = await getPlatformAdminApiContext();
  if ("response" in context) return context.response;

  const { userId } = await params;
  if (!UUID_PATTERN.test(userId)) return NextResponse.json({ error: "La cuenta no es válida." }, { status: 400 });
  if (isPlatformAdminUserId(userId)) {
    return NextResponse.json({ error: "Las cuentas administradoras se gestionan desde la configuración segura del servidor." }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "El cuerpo de la solicitud no es JSON válido." }, { status: 400 });
  }
  if (typeof body !== "object" || body === null || !("status" in body) || !["active", "suspended"].includes(String(body.status))) {
    return NextResponse.json({ error: "El estado de cuenta no es válido." }, { status: 400 });
  }

  const { data: current, error: currentError } = await context.supabase.auth.admin.getUserById(userId);
  if (currentError) {
    console.error("Platform admin account lookup failed", currentError);
    return NextResponse.json({ error: "No se pudo encontrar la cuenta." }, { status: 404 });
  }
  const { data, error } = await context.supabase.auth.admin.updateUserById(userId, {
    ban_duration: body.status === "suspended" ? "876000h" : "none",
  });
  if (error) {
    console.error("Platform admin account update failed", error);
    return NextResponse.json({ error: "No se pudo actualizar el acceso de la cuenta." }, { status: 500 });
  }

  return NextResponse.json({
    id: data.user.id,
    status: body.status,
    bannedUntil: data.user.banned_until ?? null,
    previousStatus: current.user.banned_until && Date.parse(current.user.banned_until) > Date.now() ? "suspended" : "active",
  }, { headers: { "Cache-Control": "private, no-store" } });
}
