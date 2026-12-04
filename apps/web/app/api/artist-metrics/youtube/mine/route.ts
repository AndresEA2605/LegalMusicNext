import { NextResponse } from "next/server";
import { createAdminClient } from "../../../../../lib/supabase/admin";
import { createClient } from "../../../../../lib/supabase/server";
import { decryptGoogleToken, encryptGoogleToken, getYoutubeAnalytics, isYoutubeConfigured, refreshGoogleToken } from "../../../../../lib/artist-metrics/youtube";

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

  if (!isYoutubeConfigured()) {
    return NextResponse.json({
      artists: artists.map((artist) => ({ ...artist, connection: { connected: false, configured: false, reason: "missing_config" as const } })),
    }, { headers: { "Cache-Control": "private, no-store" } });
  }

  const { data: connections, error: connectionsError } = await admin.from("artist_platform_connections")
    .select("studio_id, person_id, external_account_id, account_name, access_token_ciphertext, refresh_token_ciphertext, access_token_expires_at, updated_at")
    .in("studio_id", studioIds)
    .in("person_id", personIds)
    .eq("platform", "youtube");
  if (connectionsError) {
    const code = (connectionsError as { code?: string }).code;
    if (code === "42P01" || code === "PGRST205") {
      return NextResponse.json({
        artists: artists.map((artist) => ({ ...artist, connection: { connected: false, configured: false, reason: "migration_pending" as const } })),
      }, { headers: { "Cache-Control": "private, no-store" } });
    }
    return NextResponse.json({ error: "No se pudieron consultar las conexiones de YouTube." }, { status: 500 });
  }

  const connectionsByArtist = new Map((connections ?? []).map((connection) => [
    `${connection.studio_id}:${connection.person_id}`,
    connection,
  ]));
  try {
    const artistsWithMetrics = await Promise.all(artists.map(async (artist) => {
      const connection = connectionsByArtist.get(`${artist.studioId}:${artist.personId}`);
      if (!connection) return { ...artist, connection: { connected: false as const, configured: true } };

      let accessToken = decryptGoogleToken(connection.access_token_ciphertext);
      const expiresAt = new Date(connection.access_token_expires_at).getTime();
      if (!Number.isFinite(expiresAt) || expiresAt < Date.now() + 60_000) {
        const refreshed = await refreshGoogleToken(decryptGoogleToken(connection.refresh_token_ciphertext));
        accessToken = refreshed.accessToken;
        const { error: updateError } = await admin.from("artist_platform_connections").update({
          access_token_ciphertext: encryptGoogleToken(accessToken),
          access_token_expires_at: refreshed.expiresAt,
          updated_at: new Date().toISOString(),
        }).eq("studio_id", artist.studioId).eq("person_id", artist.personId).eq("platform", "youtube");
        if (updateError) throw new Error("connection_refresh_save_failed");
      }
      const metrics = await getYoutubeAnalytics(accessToken, connection.external_account_id);
      return {
        ...artist,
        connection: {
          connected: true as const,
          configured: true,
          accountName: connection.account_name,
          channelId: connection.external_account_id,
          connectedAt: connection.updated_at,
          metrics,
        },
      };
    }));
    return NextResponse.json({ artists: artistsWithMetrics }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof Error && error.message === "google_token_refresh_failed") {
      return NextResponse.json({ error: "La autorizaciÃ³n de YouTube caducÃ³ o fue revocada. Desconecta y vuelve a conectar la cuenta." }, { status: 409 });
    }
    return NextResponse.json({ error: "YouTube no pudo entregar las mÃ©tricas ahora. Intenta actualizar en un momento." }, { status: 502 });
  }
}
