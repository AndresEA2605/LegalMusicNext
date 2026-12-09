import { NextResponse } from "next/server";
import { getPlatformAdminApiContext } from "../../../../../lib/platform-admin-api";

export const dynamic = "force-dynamic";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ROLES = ["owner", "admin", "production", "finance", "technical", "viewer"];
const STATUSES = ["active", "suspended"];

export async function PATCH(request: Request, { params }: { params: Promise<{ membershipId: string }> }) {
  const context = await getPlatformAdminApiContext();
  if ("response" in context) return context.response;

  const { membershipId } = await params;
  if (!UUID_PATTERN.test(membershipId)) return NextResponse.json({ error: "El permiso no es válido." }, { status: 400 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "El cuerpo de la solicitud no es JSON válido." }, { status: 400 });
  }
  if (typeof body !== "object" || body === null) {
    return NextResponse.json({ error: "Los cambios de permiso no son válidos." }, { status: 400 });
  }

  const updates: { role?: string; status?: string } = {};
  if ("role" in body) {
    if (typeof body.role !== "string" || !ROLES.includes(body.role)) {
      return NextResponse.json({ error: "El rol indicado no es válido." }, { status: 400 });
    }
    updates.role = body.role;
  }
  if ("status" in body) {
    if (typeof body.status !== "string" || !STATUSES.includes(body.status)) {
      return NextResponse.json({ error: "El estado indicado no es válido." }, { status: 400 });
    }
    updates.status = body.status;
  }
  if (!Object.keys(updates).length) {
    return NextResponse.json({ error: "Indica al menos un rol o estado para actualizar." }, { status: 400 });
  }

  const { data, error } = await context.supabase
    .from("studio_memberships")
    .update(updates)
    .eq("id", membershipId)
    .select("id, studio_id, user_id, role, status")
    .maybeSingle();
  if (error) {
    console.error("Platform admin membership update failed", error);
    return NextResponse.json({ error: "No se pudo actualizar el permiso." }, { status: 500 });
  }
  if (!data) return NextResponse.json({ error: "No se encontró el permiso." }, { status: 404 });

  return NextResponse.json(data, { headers: { "Cache-Control": "private, no-store" } });
}
