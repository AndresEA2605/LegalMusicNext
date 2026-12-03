import "server-only";

import { createAdminClient } from "./supabase/admin";
import { hashAudioShareToken, isAudioShareToken } from "./audio-share-token";

export const audioShareCookieName = "legalmusic_audio_share";

export async function findActiveAudioShare(token: string) {
  if (!isAudioShareToken(token)) return null;
  const supabase = createAdminClient();
  const { data, error } = await supabase.from("work_audio_share_links")
    .select("studio_id, work_id, allow_downloads")
    .eq("token_hash", await hashAudioShareToken(token))
    .is("revoked_at", null)
    .maybeSingle();
  if (error) throw new Error(`No se pudo validar el enlace de audio: ${error.message}`);
  return data;
}
