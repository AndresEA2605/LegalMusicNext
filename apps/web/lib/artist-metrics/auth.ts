import { createClient } from "../supabase/server";

const managerRoles = ["owner", "admin", "production"];
const readerRoles = [...managerRoles, "finance", "technical", "viewer"];

export async function authorizeArtistConnection(studioId: string, personId: string, intent: "read" | "connect") {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) throw new Error("auth_required");
  const { data: membership, error } = await supabase.from("studio_memberships")
    .select("role, person_id")
    .eq("studio_id", studioId)
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle();
  if (error) throw new Error("membership_lookup_failed");
  const allowedRoles = intent === "read" ? readerRoles : managerRoles;
  const hasManagerAccess = Boolean(membership && allowedRoles.includes(membership.role));
  const isOwnArtist = membership?.role === "collaborator" && membership.person_id === personId;
  if (!hasManagerAccess && !(intent === "read" && isOwnArtist) && !(intent === "connect" && isOwnArtist)) throw new Error("artist_access_denied");
  return { supabase, user, isCollaborator: membership?.role === "collaborator" };
}
