create table public.collaborator_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  artist_name text not null default '' check (length(artist_name) <= 120),
  tagline text not null default '' check (length(tagline) <= 180),
  bio text not null default '' check (length(bio) <= 2000),
  city text not null default '' check (length(city) <= 120),
  country_code text check (country_code is null or country_code ~ '^[A-Z]{2}$'),
  genres text[] not null default '{}',
  roles text[] not null default '{}',
  links jsonb not null default '[]'::jsonb check (
    case when jsonb_typeof(links) = 'array' then jsonb_array_length(links) <= 12 else false end
  ),
  primary_color text not null default '#d8ff45' check (primary_color ~ '^#[0-9A-Fa-f]{6}$'),
  avatar_path text,
  cover_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.collaborator_profiles enable row level security;
revoke all on public.collaborator_profiles from anon, authenticated;
grant select, insert, update on public.collaborator_profiles to authenticated;

create or replace function private.can_view_collaborator_profile(target_user uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
  select exists (
    select 1
    from public.studio_memberships as artist_membership
    join public.studio_memberships as viewer_membership
      on viewer_membership.studio_id = artist_membership.studio_id
    where artist_membership.user_id = target_user
      and artist_membership.role = 'collaborator'
      and artist_membership.status = 'active'
      and artist_membership.person_id is not null
      and viewer_membership.user_id = (select auth.uid())
      and viewer_membership.status = 'active'
  );
$$;
revoke all on function private.can_view_collaborator_profile(uuid) from public, anon;
grant execute on function private.can_view_collaborator_profile(uuid) to authenticated;

create policy collaborator_profiles_self_read on public.collaborator_profiles
  for select to authenticated using (user_id = (select auth.uid()));
create policy collaborator_profiles_linked_studio_read on public.collaborator_profiles
  for select to authenticated using (private.can_view_collaborator_profile(user_id));
create policy collaborator_profiles_self_insert on public.collaborator_profiles
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy collaborator_profiles_self_update on public.collaborator_profiles
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create trigger collaborator_profiles_set_updated_at before update on public.collaborator_profiles
  for each row execute function private.set_updated_at();

create table public.collaborator_requests (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  request_type text not null check (request_type in ('obra', 'pago', 'contrato', 'evento', 'perfil', 'otro')),
  message text not null check (length(trim(message)) between 5 and 2000),
  status text not null default 'open' check (status in ('open', 'in_progress', 'resolved', 'closed')),
  response text not null default '' check (length(response) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index collaborator_requests_studio_status_created_idx
  on public.collaborator_requests (studio_id, status, created_at desc);
create index collaborator_requests_user_created_idx
  on public.collaborator_requests (user_id, created_at desc);

alter table public.collaborator_requests enable row level security;
revoke all on public.collaborator_requests from anon, authenticated;
grant select on public.collaborator_requests to authenticated;
grant insert (studio_id, user_id, request_type, message) on public.collaborator_requests to authenticated;
grant update (status, response) on public.collaborator_requests to authenticated;

create policy collaborator_requests_self_read on public.collaborator_requests
  for select to authenticated using (user_id = (select auth.uid()));
create policy collaborator_requests_studio_read on public.collaborator_requests
  for select to authenticated using (
    private.has_studio_role(studio_id, array['owner', 'admin'])
  );
create policy collaborator_requests_self_insert on public.collaborator_requests
  for insert to authenticated with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.studio_memberships as membership
      where membership.studio_id = collaborator_requests.studio_id
        and membership.user_id = (select auth.uid())
        and membership.role = 'collaborator'
        and membership.status = 'active'
        and membership.person_id is not null
    )
  );
create policy collaborator_requests_studio_update on public.collaborator_requests
  for update to authenticated
  using (private.has_studio_role(studio_id, array['owner', 'admin']))
  with check (private.has_studio_role(studio_id, array['owner', 'admin']));
create trigger collaborator_requests_set_updated_at before update on public.collaborator_requests
  for each row execute function private.set_updated_at();

create or replace function private.can_access_collaborator_files(folder text)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
begin
  if folder is null or folder !~ '^[0-9a-fA-F-]{36}$' then
    return false;
  end if;
  if folder::uuid = (select auth.uid()) then
    return true;
  end if;
  return exists (
    select 1
    from public.studio_memberships as artist_membership
    join public.studio_memberships as viewer_membership
      on viewer_membership.studio_id = artist_membership.studio_id
    where artist_membership.user_id = folder::uuid
      and artist_membership.role = 'collaborator'
      and artist_membership.status = 'active'
      and artist_membership.person_id is not null
      and viewer_membership.user_id = (select auth.uid())
      and viewer_membership.status = 'active'
  );
exception when invalid_text_representation then
  return false;
end;
$$;
revoke all on function private.can_access_collaborator_files(text) from public, anon;
grant execute on function private.can_access_collaborator_files(text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'collaborator-files',
  'collaborator-files',
  false,
  10485760,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

create policy collaborator_files_linked_read on storage.objects
  for select to authenticated using (
    bucket_id = 'collaborator-files'
    and private.can_access_collaborator_files((storage.foldername(name))[1])
  );
create policy collaborator_files_self_insert on storage.objects
  for insert to authenticated with check (
    bucket_id = 'collaborator-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
create policy collaborator_files_self_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'collaborator-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'collaborator-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
create policy collaborator_files_self_delete on storage.objects
  for delete to authenticated using (
    bucket_id = 'collaborator-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create or replace function public.get_personal_payment_history()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not exists (
    select 1 from public.user_profiles
    where user_id = current_user_id and account_type = 'collaborator'
  ) then
    raise exception 'Esta vista es para cuentas colaboradoras.' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'studio_name', rows.studio_name,
        'contract_title', rows.contract_title,
        'concept', rows.concept,
        'amount_minor', rows.amount_minor,
        'currency', rows.currency,
        'due_date', rows.due_date,
        'paid_at', rows.paid_at,
        'status', case
          when rows.status <> 'paid' and (rows.status = 'overdue' or rows.due_date < current_date) then 'overdue'
          else rows.status
        end
      ) order by rows.due_date desc, rows.id)
      from (
        select studio.name as studio_name, contract.title as contract_title, payment.id,
          payment.concept, payment.amount_minor, payment.currency, payment.due_date, payment.paid_at, payment.status
        from public.studio_memberships as membership
        join public.studios as studio on studio.id = membership.studio_id
        join public.contracts as contract
          on contract.studio_id = membership.studio_id and contract.person_id = membership.person_id
        join public.payments as payment
          on payment.studio_id = contract.studio_id and payment.contract_id = contract.id
        where membership.user_id = current_user_id
          and membership.role = 'collaborator'
          and membership.status = 'active'
          and payment.status in ('pending', 'overdue', 'paid')
        order by payment.due_date desc, payment.id
        limit 500
      ) as rows
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.get_personal_payment_history() from public, anon;
grant execute on function public.get_personal_payment_history() to authenticated;
