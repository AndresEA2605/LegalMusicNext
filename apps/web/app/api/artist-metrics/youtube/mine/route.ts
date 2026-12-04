import { NextResponse } from "next/server";
import { createAdminClient } from "../../../../../lib/supabase/admin";
import { createClient } from "../../../../../lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Inicia sesión para consultar tus métricas." }, { status: 401 });

  const admin = createAdminClient();
  const { data: profile, error: profileError } = await admin.from("user_profiles").select("account_type").eq("user_id", user.id).maybeSingle();
  if (profileError || profile?.account_type !== "collaborator") return NextResponse.json({ error: "Esta vista es solo para artistas colaboradores." }, { status: 403 });

  const { data: memberships, error: membershipError } = await admin.from("studio_memberships")
    .select("studio_id, person_id")
    .eq("user_id", user.id).eq("role", "collaborator").eq("status", "active").not("person_id", "is", null);
  if (membershipError) return NextResponse.json({ error: "No se pudieron cargar tus perfiles de artista." }, { status: 500 });
  if (!memberships?.length) return NextResponse.json({ artists: [] }, { headers: { "Cache-Control": "private, no-store" } });

  const studioIds = [...new Set(memberships.map((membership) => membership.studio_id))];
  const personIds = [...new Set(memberships.map((membership) => membership.person_id).filter((id): id is string => Boolean(id)))];
  const [{ data: studios }, { data: people }] = await Promise.all([
    admin.from("studios").select("id, name").in("id", studioIds),
    admin.from("people").select("id, studio_id, display_name").in("id", personIds),
  ]);
  const studioNames = new Map((studios ?? []).map((studio) => [studio.id, studio.name]));
  const peopleByKey = new Map((people ?? []).map((person) => [`${person.studio_id}:${person.id}`, person.display_name]));
  const artists = memberships.filter((membership) => membership.person_id).map((membership) => ({
    studioId: membership.studio_id,
    personId: membership.person_id,
    studioName: studioNames.get(membership.studio_id) ?? "Estudio",
    artistName: peopleByKey.get(`${membership.studio_id}:${membership.person_id}`) ?? "Perfil de artista",
  }));
  return NextResponse.json({ artists }, { headers: { "Cache-Control": "private, no-store" } });
}
