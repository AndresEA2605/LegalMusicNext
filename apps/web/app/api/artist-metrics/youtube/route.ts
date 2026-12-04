import { NextRequest, NextResponse } from "next/server";
import { authorizeArtistConnection } from "../../../../lib/artist-metrics/auth";
import { decryptGoogleToken, encryptGoogleToken, getYoutubeAnalytics, isYoutubeConfigured, refreshGoogleToken } from "../../../../lib/artist-metrics/youtube";
import { createAdminClient } from "../../../../lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function responseError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}

function unconfiguredResponse(reason: "missing_config" | "migration_pending") {
  return NextResponse.json(
    { connected: false, configured: false, reason },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

function ids(request: NextRequest) {
  const studioId = request.nextUrl.searchParams.get("studioId") ?? "";
  const personId = request.nextUrl.searchParams.get("personId") ?? "";
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return uuid.test(studioId) && uuid.test(personId) ? { studioId, personId } : null;
}

export async function GET(request: NextRequest) {
  const target = ids(request);
  if (!target) return responseError("Selecciona un artista válido.", 400);
  try {
    await authorizeArtistConnection(target.studioId, target.personId, "read");
    if (!isYoutubeConfigured()) return unconfiguredResponse("missing_config");
    const admin = createAdminClient();
    const { data: connection, error } = await admin.from("artist_platform_connections")
      .select("external_account_id, account_name, access_token_ciphertext, refresh_token_ciphertext, access_token_expires_at, updated_at")
      .eq("studio_id", target.studioId).eq("person_id", target.personId).eq("platform", "youtube").maybeSingle();
    if (error) {
      const record = error as { code?: string };
      if (record.code === "42P01" || record.code === "PGRST205") return unconfiguredResponse("migration_pending");
      throw new Error("connection_lookup_failed");
    }
    if (!connection) return NextResponse.json({ connected: false, configured: true }, { headers: { "Cache-Control": "private, no-store" } });

    let accessToken = decryptGoogleToken(connection.access_token_ciphertext);
    const expiresAt = new Date(connection.access_token_expires_at).getTime();
    if (!Number.isFinite(expiresAt) || expiresAt < Date.now() + 60_000) {
      const refreshed = await refreshGoogleToken(decryptGoogleToken(connection.refresh_token_ciphertext));
      accessToken = refreshed.accessToken;
      const { error: updateError } = await admin.from("artist_platform_connections").update({
        access_token_ciphertext: encryptGoogleToken(accessToken),
        access_token_expires_at: refreshed.expiresAt,
        updated_at: new Date().toISOString(),
      }).eq("studio_id", target.studioId).eq("person_id", target.personId).eq("platform", "youtube");
      if (updateError) throw new Error("connection_refresh_save_failed");
    }
    const metrics = await getYoutubeAnalytics(accessToken, connection.external_account_id);
    return NextResponse.json({ connected: true, configured: true, accountName: connection.account_name, channelId: connection.external_account_id, connectedAt: connection.updated_at, metrics }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown";
    if (message === "auth_required") return responseError("Inicia sesión para consultar estas métricas.", 401);
    if (message === "artist_access_denied") return responseError("No tienes acceso a las métricas de este artista.", 403);
    if (message === "google_token_refresh_failed") return responseError("La autorización de YouTube caducó o fue revocada. Desconecta y vuelve a conectar la cuenta.", 409);
    if (message.includes("ARTIST_METRICS_ENCRYPTION_KEY") || message.includes("Falta configurar")) return unconfiguredResponse("missing_config");
    return responseError("YouTube no pudo entregar las métricas ahora. Intenta actualizar en un momento.", 502);
  }
}

export async function DELETE(request: NextRequest) {
  const target = ids(request);
  if (!target) return responseError("Selecciona un artista válido.", 400);
  try {
    await authorizeArtistConnection(target.studioId, target.personId, "connect");
    const admin = createAdminClient();
    const { data: connection, error: lookupError } = await admin.from("artist_platform_connections")
      .select("refresh_token_ciphertext").eq("studio_id", target.studioId).eq("person_id", target.personId).eq("platform", "youtube").maybeSingle();
    if (lookupError) {
      const record = lookupError as { code?: string };
      if (record.code === "42P01" || record.code === "PGRST205") return unconfiguredResponse("migration_pending");
      throw new Error("disconnect_failed");
    }
    if (connection?.refresh_token_ciphertext) {
      const token = decryptGoogleToken(connection.refresh_token_ciphertext);
      await fetch("https://oauth2.googleapis.com/revoke", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token }),
        cache: "no-store",
      }).catch(() => undefined);
    }
    const { error } = await admin.from("artist_platform_connections").delete()
      .eq("studio_id", target.studioId).eq("person_id", target.personId).eq("platform", "youtube");
    if (error) throw new Error("disconnect_failed");
    return NextResponse.json({ connected: false, configured: isYoutubeConfigured() }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown";
    if (message === "auth_required") return responseError("Inicia sesión para desconectar YouTube.", 401);
    if (message === "artist_access_denied") return responseError("Solo el artista o el equipo autorizado pueden desconectar esta cuenta.", 403);
    return responseError("No se pudo desconectar la cuenta de YouTube.", 500);
  }
}
