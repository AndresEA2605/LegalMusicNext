-- Pending collaborator invitations must remain visible until the collaborator accepts them.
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

create or replace function public.get_my_studio_invitations()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  current_email text := lower(coalesce((select auth.jwt() ->> 'email'), ''));
  invitation_list jsonb;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if not exists (
    select 1 from public.user_profiles
    where user_id = current_user_id and account_type = 'collaborator'
  ) then
    return '[]'::jsonb;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', invite.id,
    'studio_id', invite.studio_id,
    'studio_name', studio.name,
    'person_name', person.display_name,
    'expires_at', invite.expires_at
  ) order by invite.created_at, studio.name), '[]'::jsonb)
  into invitation_list
  from public.studio_invites as invite
  join public.studios as studio on studio.id = invite.studio_id
  join public.people as person on person.studio_id = invite.studio_id and person.id = invite.person_id
  where invite.status = 'pending'
    and invite.expires_at > now()
    and invite.role = 'collaborator'
    and invite.person_id is not null
    and (invite.invitee_user_id = current_user_id or (invite.invitee_user_id is null and lower(invite.email) = current_email));

  return invitation_list;
end;
$$;

revoke all on function public.get_my_studio_invitations() from public, anon;
grant execute on function public.get_my_studio_invitations() to authenticated;
