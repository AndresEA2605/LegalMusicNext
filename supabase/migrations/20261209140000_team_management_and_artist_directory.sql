-- Organización del directorio de artistas y gestión de roles del equipo.
-- Todo el trabajo pesado ocurre en una sola llamada por pantalla para ahorrar
-- peticiones en el plan Free.

-- Directorio paginado con búsqueda, filtros, orden y métricas por artista.
create or replace function public.get_people_directory(
  p_studio_id uuid,
  p_search text default '',
  p_person_type text default '',
  p_role text default '',
  p_sort text default 'name',
  p_limit integer default 20,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  normalized_search text := lower(trim(coalesce(p_search, '')));
  safe_limit integer := least(greatest(coalesce(p_limit, 20), 1), 100);
  safe_offset integer := greatest(coalesce(p_offset, 0), 0);
  sort_key text := case when p_sort in ('name', 'recent', 'works') then p_sort else 'name' end;
begin
  if p_studio_id is null
    or not private.has_studio_role(p_studio_id, array['owner', 'admin', 'production', 'finance', 'technical', 'viewer']) then
    raise exception 'No tienes acceso a este estudio.' using errcode = '42501';
  end if;

  return (
    with filtered as (
      select
        p.*,
        (select count(*) from public.work_participants as wp
          where wp.studio_id = p.studio_id and wp.person_id = p.id) as works_count,
        (select count(*) from public.contracts as c
          where c.studio_id = p.studio_id and c.person_id = p.id) as contracts_count,
        (select count(*) from public.events as e
          where e.studio_id = p.studio_id and e.person_id = p.id) as events_count
      from public.people as p
      where p.studio_id = p_studio_id
        and (coalesce(p_person_type, '') = '' or p.person_type = p_person_type)
        and (coalesce(p_role, '') = '' or p_role = any (p.roles))
        and (
          normalized_search = ''
          or lower(p.display_name) like '%' || normalized_search || '%'
          or lower(coalesce(p.company_name, '')) like '%' || normalized_search || '%'
          or lower(coalesce(p.email, '')) like '%' || normalized_search || '%'
        )
    ),
    page as (
      select filtered.*, row_number() over () as position
      from filtered
      order by
        case when sort_key = 'recent' then filtered.created_at end desc nulls last,
        case when sort_key = 'works' then filtered.works_count end desc nulls last,
        filtered.display_name asc,
        filtered.id asc
      limit safe_limit offset safe_offset
    )
    select jsonb_build_object(
      'items', coalesce((select jsonb_agg(to_jsonb(page) - 'position' order by position) from page), '[]'::jsonb),
      'total', (select count(*) from filtered),
      'limit', safe_limit,
      'offset', safe_offset,
      'summary', (
        select jsonb_build_object(
          'people', count(*),
          'with_works', count(*) filter (where exists (
            select 1 from public.work_participants as wp
            where wp.studio_id = p_studio_id and wp.person_id = p.id
          )),
          'with_contracts', count(*) filter (where exists (
            select 1 from public.contracts as c
            where c.studio_id = p_studio_id and c.person_id = p.id
          )),
          'new_this_month', count(*) filter (where p.created_at >= date_trunc('month', now()))
        )
        from public.people as p
        where p.studio_id = p_studio_id
      )
    )
  );
end;
$$;

revoke all on function public.get_people_directory(uuid, text, text, text, text, integer, integer) from public, anon;
grant execute on function public.get_people_directory(uuid, text, text, text, text, integer, integer) to authenticated;

-- Equipo del estudio: solo cuentas de estudio (propietario, administración y
-- áreas). Los artistas colaboradores se gestionan desde su invitación propia.
create or replace function public.get_studio_team(p_studio_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  member_list jsonb;
begin
  if p_studio_id is null
    or not private.has_studio_role(p_studio_id, array['owner', 'admin']) then
    raise exception 'No tienes permiso para ver el equipo de este estudio.' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', membership.id,
    'user_id', membership.user_id,
    'email', account.email,
    'role', membership.role,
    'status', membership.status,
    'person_name', person.display_name,
    'created_at', membership.created_at
  ) order by case membership.role
      when 'owner' then 0
      when 'admin' then 1
      when 'production' then 2
      when 'finance' then 3
      when 'technical' then 4
      else 5
    end, membership.created_at), '[]'::jsonb)
  into member_list
  from public.studio_memberships as membership
  join auth.users as account on account.id = membership.user_id
  left join public.people as person
    on person.studio_id = membership.studio_id and person.id = membership.person_id
  where membership.studio_id = p_studio_id
    and membership.status = 'active'
    and membership.role <> 'collaborator';

  return jsonb_build_object('members', member_list);
end;
$$;

revoke all on function public.get_studio_team(uuid) from public, anon;
grant execute on function public.get_studio_team(uuid) to authenticated;

create or replace function public.add_studio_member(
  p_studio_id uuid,
  p_email text,
  p_role text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  target_email text := lower(trim(coalesce(p_email, '')));
  target_user_id uuid;
  target_account_type text;
  new_membership_id uuid;
begin
  if current_user_id is null
    or not private.has_studio_role(p_studio_id, array['owner', 'admin']) then
    raise exception 'No tienes permiso para invitar miembros a este estudio.' using errcode = '42501';
  end if;
  if p_role is null or p_role not in ('admin', 'production', 'finance', 'technical', 'viewer') then
    raise exception 'Selecciona un rol válido para el equipo.' using errcode = '22023';
  end if;
  if target_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'Escribe un correo electrónico válido.' using errcode = '22023';
  end if;

  select account.id, profile.account_type
  into target_user_id, target_account_type
  from auth.users as account
  join public.user_profiles as profile on profile.user_id = account.id
  where lower(account.email) = target_email;

  if not found then
    raise exception 'No existe una cuenta registrada con ese correo. Pídele que cree su cuenta primero.' using errcode = 'P0002';
  end if;
  if target_account_type <> 'studio_manager' then
    raise exception 'Ese correo pertenece a una cuenta colaboradora; invítala desde el equipo colaborador.' using errcode = '22023';
  end if;
  if target_user_id = current_user_id then
    raise exception 'Ya formas parte de este estudio.' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.studio_memberships
    where studio_id = p_studio_id and user_id = target_user_id
  ) then
    raise exception 'Esa cuenta ya tiene acceso a este estudio.' using errcode = '23505';
  end if;

  insert into public.studio_memberships (studio_id, user_id, role)
  values (p_studio_id, target_user_id, p_role)
  returning id into new_membership_id;

  return jsonb_build_object('id', new_membership_id, 'email', target_email, 'role', p_role);
end;
$$;

revoke all on function public.add_studio_member(uuid, text, text) from public, anon;
grant execute on function public.add_studio_member(uuid, text, text) to authenticated;

create or replace function public.update_studio_member_role(
  p_studio_id uuid,
  p_membership_id uuid,
  p_role text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  target public.studio_memberships%rowtype;
begin
  if current_user_id is null
    or not private.has_studio_role(p_studio_id, array['owner', 'admin']) then
    raise exception 'No tienes permiso para cambiar roles en este estudio.' using errcode = '42501';
  end if;
  if p_role is null or p_role not in ('admin', 'production', 'finance', 'technical', 'viewer') then
    raise exception 'Selecciona un rol válido para el equipo.' using errcode = '22023';
  end if;

  select * into target
  from public.studio_memberships
  where id = p_membership_id and studio_id = p_studio_id
  for update;

  if not found then
    raise exception 'No encontramos ese miembro en el estudio.' using errcode = 'P0002';
  end if;
  if target.role = 'owner' then
    raise exception 'El rol de propietario no se puede modificar.' using errcode = '42501';
  end if;
  if target.role = 'collaborator' then
    raise exception 'Los artistas colaboradores se gestionan desde su invitación.' using errcode = '22023';
  end if;
  if target.user_id = current_user_id then
    raise exception 'No puedes cambiar tu propio rol.' using errcode = '42501';
  end if;

  update public.studio_memberships
  set role = p_role
  where id = target.id;

  return jsonb_build_object('id', target.id, 'role', p_role);
end;
$$;

revoke all on function public.update_studio_member_role(uuid, uuid, text) from public, anon;
grant execute on function public.update_studio_member_role(uuid, uuid, text) to authenticated;

create or replace function public.remove_studio_member(
  p_studio_id uuid,
  p_membership_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  target public.studio_memberships%rowtype;
begin
  if current_user_id is null
    or not private.has_studio_role(p_studio_id, array['owner', 'admin']) then
    raise exception 'No tienes permiso para quitar miembros de este estudio.' using errcode = '42501';
  end if;

  select * into target
  from public.studio_memberships
  where id = p_membership_id and studio_id = p_studio_id
  for update;

  if not found then
    raise exception 'No encontramos ese miembro en el estudio.' using errcode = 'P0002';
  end if;
  if target.role = 'owner' then
    raise exception 'El propietario del estudio no se puede quitar.' using errcode = '42501';
  end if;
  if target.role = 'collaborator' then
    raise exception 'Los artistas colaboradores se gestionan desde su invitación.' using errcode = '22023';
  end if;
  if target.user_id = current_user_id then
    raise exception 'No puedes quitarte a ti mismo del estudio.' using errcode = '42501';
  end if;

  delete from public.studio_memberships where id = target.id;

  return jsonb_build_object('id', target.id, 'removed', true);
end;
$$;

revoke all on function public.remove_studio_member(uuid, uuid) from public, anon;
grant execute on function public.remove_studio_member(uuid, uuid) to authenticated;
