import { NextResponse } from "next/server";
import { getPlatformAdminApiContext } from "../../../../../lib/platform-admin-api";

export const dynamic = "force-dynamic";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function PATCH(request: Request, { params }: { params: Promise<{ studioId: string }> }) {
  const context = await getPlatformAdminApiContext();
  if ("response" in context) return context.response;

  const { studioId } = await params;
  if (!UUID_PATTERN.test(studioId)) return NextResponse.json({ error: "El estudio no es válido." }, { status: 400 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "El cuerpo de la solicitud no es JSON válido." }, { status: 400 });
  }
  if (typeof body !== "object" || body === null || !("name" in body) || typeof body.name !== "string") {
    return NextResponse.json({ error: "El nombre del estudio no es válido." }, { status: 400 });
  }
  const name = body.name.trim();
  if (name.length < 1 || name.length > 120) {
    return NextResponse.json({ error: "El nombre debe tener entre 1 y 120 caracteres." }, { status: 400 });
  }

  const { data, error } = await context.supabase
    .from("studios")
    .update({ name })
    .eq("id", studioId)
    .select("id, name, updated_at")
    .maybeSingle();
  if (error) {
    console.error("Platform admin studio update failed", error);
    return NextResponse.json({ error: "No se pudo actualizar el estudio." }, { status: 500 });
  }
  if (!data) return NextResponse.json({ error: "No se encontró el estudio." }, { status: 404 });

  return NextResponse.json(data, { headers: { "Cache-Control": "private, no-store" } });
}

const AUDITED_STUDIO_TABLES = [
  "work_audio_share_links",
  "accounts_payable",
  "integration_connections",
  "files",
  "rider_microphones",
  "riders",
  "payments",
  "events",
  "contracts",
  "work_participants",
  "works",
  "people",
  "studio_invites",
  "studio_memberships",
] as const;

export async function DELETE(_request: Request, { params }: { params: Promise<{ studioId: string }> }) {
  const context = await getPlatformAdminApiContext();
  if ("response" in context) return context.response;

  const { studioId } = await params;
  if (!UUID_PATTERN.test(studioId)) {
    return NextResponse.json({ error: "El estudio no es válido." }, { status: 400 });
  }

  const { data: existing, error: lookupError } = await context.supabase
    .from("studios")
    .select("id, name")
    .eq("id", studioId)
    .maybeSingle();
  if (lookupError) {
    console.error("Platform admin studio lookup failed", lookupError);
    return NextResponse.json({ error: "No se pudo verificar el estudio." }, { status: 500 });
  }
  if (!existing) {
    return NextResponse.json({ error: "No se encontró el estudio." }, { status: 404 });
  }

  // Delete audited child rows while the studio still exists so AFTER DELETE audit triggers succeed,
  // then clear audit_events (ON DELETE RESTRICT) before deleting the studio itself.
  for (const table of AUDITED_STUDIO_TABLES) {
    const { error: childError } = await context.supabase
      .from(table)
      .delete()
      .eq("studio_id", studioId);
    if (childError && childError.code !== "42P01") {
      console.error(`Platform admin studio cleanup failed on ${table}`, childError);
      return NextResponse.json({ error: `No se pudo limpiar ${table} del estudio.` }, { status: 500 });
    }
  }

  const { error: auditError } = await context.supabase
    .from("audit_events")
    .delete()
    .eq("studio_id", studioId);
  if (auditError) {
    console.error("Platform admin studio audit cleanup failed", auditError);
    return NextResponse.json({ error: "No se pudieron limpiar los registros de auditoría del estudio." }, { status: 500 });
  }

  const { data: deleted, error: deleteError } = await context.supabase
    .from("studios")
    .delete()
    .eq("id", studioId)
    .select("id, name")
    .maybeSingle();
  if (deleteError) {
    console.error("Platform admin studio delete failed", deleteError);
    return NextResponse.json({ error: "No se pudo eliminar el estudio." }, { status: 500 });
  }
  if (!deleted) {
    return NextResponse.json({ error: "No se encontró el estudio." }, { status: 404 });
  }

  return NextResponse.json({ deleted: true, id: deleted.id, name: deleted.name }, { headers: { "Cache-Control": "private, no-store" } });
}
