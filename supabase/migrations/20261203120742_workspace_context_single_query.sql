create or replace function public.get_my_workspace()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  profile_username text;
  profile_account_type text;
  studio_list jsonb;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select username, account_type
  into profile_username, profile_account_type
  from public.user_profiles
  where user_id = current_user_id;
  if not found then
    raise exception 'No se encontró el perfil de esta cuenta.' using errcode = 'P0002';
  end if;

  if profile_account_type = 'collaborator' then
    perform public.accept_pending_studio_invites();
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', membership.studio_id,
    'name', studio.name,
    'role', membership.role
  ) order by membership.created_at, studio.name), '[]'::jsonb)
  into studio_list
  from public.studio_memberships as membership
  join public.studios as studio on studio.id = membership.studio_id
  where membership.user_id = current_user_id
    and membership.status = 'active';

  return jsonb_build_object(
    'user_id', current_user_id,
    'username', profile_username,
    'account_type', profile_account_type,
    'studios', studio_list
  );
end;
$$;

revoke all on function public.get_my_workspace() from public, anon;
grant execute on function public.get_my_workspace() to authenticated;
