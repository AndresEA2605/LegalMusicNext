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
