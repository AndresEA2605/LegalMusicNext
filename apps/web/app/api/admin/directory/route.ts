import { NextResponse } from "next/server";
import { getPlatformAdminApiContext } from "../../../../lib/platform-admin-api";
import { isPlatformAdminUserId } from "../../../../lib/platform-admin";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;

type AdminUserContact = {
  user_id: string;
  email: string | null;
  banned_until: string | null;
};

function getPage(value: string | null): number | null {
  if (value === null) return 1;
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 ? page : null;
}

function isSuspendedUntil(value: string | null | undefined) {
  return Boolean(value && Date.parse(value) > Date.now());
}

export async function GET(request: Request) {
  const context = await getPlatformAdminApiContext();
  if ("response" in context) return context.response;

  const search = new URL(request.url).searchParams;
  const kind = search.get("kind");
  const page = getPage(search.get("page"));
  if (!["accounts", "artists", "studios"].includes(kind ?? "") || page === null) {
    return NextResponse.json({ error: "El tipo de directorio o la página no son válidos." }, { status: 400 });
  }

  const start = (page - 1) * PAGE_SIZE;
  const end = start + PAGE_SIZE - 1;

  if (kind === "accounts") {
    const { data, error } = await context.supabase.auth.admin.listUsers({ page, perPage: PAGE_SIZE });
    if (error) {
      console.error("Platform admin account directory query failed", error);
      return NextResponse.json({ error: "No se pudieron cargar las cuentas." }, { status: 500 });
    }

    const userIds = data.users.map((user) => user.id);
    const { data: profiles, error: profilesError } = userIds.length
      ? await context.supabase.from("user_profiles").select("user_id, username, account_type").in("user_id", userIds)
      : { data: [], error: null };
    if (profilesError) {
      console.error("Platform admin account profile query failed", profilesError);
      return NextResponse.json({ error: "No se pudieron cargar los perfiles de cuenta." }, { status: 500 });
    }
    const profilesByUserId = new Map((profiles ?? []).map((profile) => [profile.user_id, profile]));
    return NextResponse.json({
      kind,
      page,
      hasMore: data.users.length === PAGE_SIZE,
      items: data.users.map((user) => ({
        id: user.id,
        email: user.email ?? null,
        createdAt: user.created_at,
        lastSignInAt: user.last_sign_in_at ?? null,
        bannedUntil: user.banned_until ?? null,
        isSuspended: isSuspendedUntil(user.banned_until),
        isPlatformAdmin: isPlatformAdminUserId(user.id),
        profile: profilesByUserId.get(user.id) ?? null,
      })),
    }, { headers: { "Cache-Control": "private, no-store" } });
  }

  if (kind === "artists") {
    const { data: profiles, error } = await context.supabase
      .from("user_profiles")
      .select("user_id, username, created_at")
      .eq("account_type", "collaborator")
      .order("created_at", { ascending: false })
      .range(start, end);
    if (error) {
      console.error("Platform admin artist directory query failed", error);
      return NextResponse.json({ error: "No se pudieron cargar los artistas." }, { status: 500 });
    }

    const userIds = (profiles ?? []).map((profile) => profile.user_id);
    const [artistProfilesResult, authUsersResult] = await Promise.all([
      userIds.length
        ? context.supabase.from("collaborator_profiles").select("user_id, artist_name, city, country_code").in("user_id", userIds)
        : Promise.resolve({ data: [], error: null }),
      userIds.length
        ? context.supabase.rpc("get_platform_admin_user_contacts", { p_user_ids: userIds })
        : Promise.resolve({ data: [], error: null }),
    ]);
    const { data: artistProfiles, error: artistProfilesError } = artistProfilesResult;
    const { data: authUsers, error: authUsersError } = authUsersResult;
    if (artistProfilesError) {
      console.error("Platform admin artist profile query failed", artistProfilesError);
      return NextResponse.json({ error: "No se pudieron cargar los perfiles de artista." }, { status: 500 });
    }
    if (authUsersError) {
      console.error("Platform admin artist account query failed", authUsersError);
      return NextResponse.json({ error: "No se pudieron cargar las cuentas de artista." }, { status: 500 });
    }
    const artistProfilesByUserId = new Map((artistProfiles ?? []).map((profile) => [profile.user_id, profile]));
    const usersById = new Map(((authUsers ?? []) as AdminUserContact[]).map((user) => [user.user_id, user]));
    return NextResponse.json({
      kind,
      page,
      hasMore: (profiles ?? []).length === PAGE_SIZE,
      items: (profiles ?? []).map((profile) => ({
        id: profile.user_id,
        username: profile.username,
        email: usersById.get(profile.user_id)?.email ?? null,
        bannedUntil: usersById.get(profile.user_id)?.banned_until ?? null,
        isSuspended: isSuspendedUntil(usersById.get(profile.user_id)?.banned_until),
        isPlatformAdmin: isPlatformAdminUserId(profile.user_id),
        createdAt: profile.created_at,
        artist: artistProfilesByUserId.get(profile.user_id) ?? null,
      })),
    }, { headers: { "Cache-Control": "private, no-store" } });
  }

  const { data: studios, error } = await context.supabase
    .from("studios")
    .select("id, name, created_by, created_at, updated_at")
    .order("created_at", { ascending: false })
    .range(start, end);
  if (error) {
    console.error("Platform admin studio directory query failed", error);
    return NextResponse.json({ error: "No se pudieron cargar los estudios." }, { status: 500 });
  }

  const studioIds = (studios ?? []).map((studio) => studio.id);
  const { data: memberships, error: membershipsError } = studioIds.length
    ? await context.supabase
      .from("studio_memberships")
      .select("id, studio_id, user_id, role, status")
      .in("studio_id", studioIds)
    : { data: [], error: null };
  if (membershipsError) {
    console.error("Platform admin studio membership query failed", membershipsError);
    return NextResponse.json({ error: "No se pudieron cargar los permisos de los estudios." }, { status: 500 });
  }

  const memberUserIds = Array.from(new Set((memberships ?? []).map((membership) => membership.user_id)));
  const { data: profiles, error: profilesError } = memberUserIds.length
    ? await context.supabase.from("user_profiles").select("user_id, username").in("user_id", memberUserIds)
    : { data: [], error: null };
  if (profilesError) {
    console.error("Platform admin studio account query failed", profilesError);
    return NextResponse.json({ error: "No se pudieron cargar las cuentas de los estudios." }, { status: 500 });
  }

  const usernamesByUserId = new Map((profiles ?? []).map((profile) => [profile.user_id, profile.username]));
  const membershipsByStudioId = new Map<string, typeof memberships>();
  for (const membership of memberships ?? []) {
    const studioMemberships = membershipsByStudioId.get(membership.studio_id) ?? [];
    studioMemberships.push(membership);
    membershipsByStudioId.set(membership.studio_id, studioMemberships);
  }
  return NextResponse.json({
    kind,
    page,
    hasMore: (studios ?? []).length === PAGE_SIZE,
    items: (studios ?? []).map((studio) => ({
      id: studio.id,
      name: studio.name,
      createdBy: studio.created_by,
      createdAt: studio.created_at,
      updatedAt: studio.updated_at,
      members: (membershipsByStudioId.get(studio.id) ?? []).map((membership) => ({
        id: membership.id,
        userId: membership.user_id,
        username: usernamesByUserId.get(membership.user_id) ?? null,
        role: membership.role,
        status: membership.status,
      })),
    })),
  }, { headers: { "Cache-Control": "private, no-store" } });
}
