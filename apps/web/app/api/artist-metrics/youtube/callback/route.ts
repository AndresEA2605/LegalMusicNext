import { NextRequest, NextResponse } from "next/server";
import { authorizeArtistConnection } from "../../../../../lib/artist-metrics/auth";
import { createAdminClient } from "../../../../../lib/supabase/admin";
import { createClient } from "../../../../../lib/supabase/server";
import { encryptGoogleToken, exchangeGoogleCode, getYoutubeChannel, verifyYoutubeOAuthState, youtubeOAuthCookieName } from "../../../../../lib/artist-metrics/youtube";

export const runtime = "nodejs";

function returnToApp(request: NextRequest, result: "connected" | "error") {
  const response = NextResponse.redirect(new URL(`/artists?youtube=${result}`, request.nextUrl.origin));
  response.cookies.delete(youtubeOAuthCookieName());
  return response;
}

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const nonce = request.cookies.get(youtubeOAuthCookieName())?.value ?? "";
  if (!code || !state || !nonce) return returnToApp(request, "error");
  try {
    const details = verifyYoutubeOAuthState(state, nonce);
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user || user.id !== details.userId) return returnToApp(request, "error");
    await authorizeArtistConnection(details.studioId, details.personId, "connect");
    const tokens = await exchangeGoogleCode(code);
    const channel = await getYoutubeChannel(tokens.accessToken);
    if (!tokens.refreshToken) throw new Error("refresh_token_missing");
    const admin = createAdminClient();
    const { error } = await admin.from("artist_platform_connections").upsert({
      studio_id: details.studioId,
      person_id: details.personId,
      platform: "youtube",
      external_account_id: channel.channelId,
      account_name: channel.channelName,
      access_token_ciphertext: encryptGoogleToken(tokens.accessToken),
      refresh_token_ciphertext: encryptGoogleToken(tokens.refreshToken),
      access_token_expires_at: tokens.expiresAt,
      scopes: tokens.scope.split(" ").filter(Boolean),
      connected_by: user.id,
      updated_at: new Date().toISOString(),
    }, { onConflict: "studio_id,person_id,platform" });
    if (error) throw new Error("connection_save_failed");
    return returnToApp(request, "connected");
  } catch {
    return returnToApp(request, "error");
  }
}
