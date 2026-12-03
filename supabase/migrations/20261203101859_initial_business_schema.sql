-- LegalMusic Next: multi-studio business model and database access rules.
-- Money is stored in the currency's minor unit (integer), never floating point.

create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create table public.studios (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, created_by)
);

create table public.studio_memberships (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'production', 'finance', 'technical', 'viewer')),
  status text not null default 'active' check (status in ('active', 'suspended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (studio_id, user_id),
  unique (studio_id, id)
);

create index studio_memberships_user_status_idx on public.studio_memberships (user_id, status, studio_id);
create unique index studio_memberships_single_owner_idx on public.studio_memberships (studio_id) where role = 'owner';

create table public.studio_invites (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios(id) on delete cascade,
  email text not null check (length(trim(email)) between 3 and 320),
  role text not null check (role in ('admin', 'production', 'finance', 'technical', 'viewer')),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked', 'expired')),
  invited_by uuid not null references auth.users(id) on delete restrict,
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (email = lower(trim(email))),
  check (expires_at > created_at and expires_at <= created_at + interval '30 days')
);
create index studio_invites_email_status_idx on public.studio_invites (lower(email), status, expires_at);
create unique index studio_invites_single_pending_idx on public.studio_invites (studio_id, email) where status = 'pending';

create table public.user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  theme text not null default 'dark' check (theme in ('dark', 'light', 'system')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.people (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios(id) on delete cascade,
  display_name text not null check (length(trim(display_name)) between 1 and 180),
  person_type text not null default 'other' check (person_type in ('individual', 'company', 'band', 'other')),
  roles text[] not null default '{}',
  email text,
  phone text,
  whatsapp text,
  country_code char(2),
  city text,
  company_name text,
  notes text,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (studio_id, id),
  check (country_code is null or country_code ~ '^[A-Z]{2}$')
);
create index people_studio_name_idx on public.people (studio_id, display_name, id);
create index people_roles_gin_idx on public.people using gin (roles);

create table public.works (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios(id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 240),
  alternative_title text,
  status text not null default 'borrador' check (status in ('borrador', 'en_proceso', 'lanzada', 'archivada')),
  work_type text,
  genre text,
  release_date date,
  created_date date,
  language text,
  duration_seconds integer check (duration_seconds is null or duration_seconds >= 0),
  internal_code text,
  isrc text,
  iswc text,
  description text,
  notes text,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (studio_id, id)
);
create index works_studio_status_created_idx on public.works (studio_id, status, created_at desc, id);
create index works_studio_title_idx on public.works (studio_id, title, id);
create unique index works_studio_isrc_unique_idx on public.works (studio_id, isrc) where isrc is not null and isrc <> '';
create unique index works_studio_iswc_unique_idx on public.works (studio_id, iswc) where iswc is not null and iswc <> '';

create table public.work_participants (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null,
  work_id uuid not null,
  person_id uuid not null,
  roles text[] not null default '{}',
  composition_percentage numeric(5,2) check (composition_percentage is null or composition_percentage between 0 and 100),
  lyrics_percentage numeric(5,2) check (lyrics_percentage is null or lyrics_percentage between 0 and 100),
  publishing_percentage numeric(5,2) check (publishing_percentage is null or publishing_percentage between 0 and 100),
  master_percentage numeric(5,2) check (master_percentage is null or master_percentage between 0 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (studio_id, work_id) references public.works(studio_id, id) on delete cascade,
  foreign key (studio_id, person_id) references public.people(studio_id, id) on delete restrict,
  unique (studio_id, work_id, person_id),
  unique (studio_id, id)
);
create index work_participants_person_idx on public.work_participants (studio_id, person_id, work_id);

create table public.contracts (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios(id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 240),
  contract_type text not null,
  person_id uuid,
  amount_minor bigint not null check (amount_minor >= 0),
  currency char(3) not null default 'COP' check (currency ~ '^[A-Z]{3}$'),
  start_date date,
  end_date date,
  status text not null default 'borrador' check (status in ('borrador', 'firmado', 'en_ejecucion', 'completado', 'cancelado')),
  description text,
  payment_frequency text check (payment_frequency is null or payment_frequency in ('unico', 'diario', 'semanal', 'quincenal', 'mensual', 'trimestral', 'semestral', 'anual', 'personalizado')),
  installment_minor bigint check (installment_minor is null or installment_minor >= 0),
  first_installment_minor bigint check (first_installment_minor is null or first_installment_minor >= 0),
  payment_day smallint check (payment_day is null or payment_day between 1 and 31),
  custom_days smallint check (custom_days is null or custom_days > 0),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (studio_id, id),
  foreign key (studio_id, person_id) references public.people(studio_id, id) on delete restrict,
  check (end_date is null or start_date is null or end_date >= start_date)
);
create index contracts_studio_status_updated_idx on public.contracts (studio_id, status, updated_at desc, id);
create index contracts_studio_person_idx on public.contracts (studio_id, person_id) where person_id is not null;
create index contracts_studio_end_date_idx on public.contracts (studio_id, end_date, id) where end_date is not null;

create table public.contract_works (
  studio_id uuid not null,
  contract_id uuid not null,
  work_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (studio_id, contract_id, work_id),
  foreign key (studio_id, contract_id) references public.contracts(studio_id, id) on delete cascade,
  foreign key (studio_id, work_id) references public.works(studio_id, id) on delete cascade
);
create index contract_works_work_idx on public.contract_works (studio_id, work_id, contract_id);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null,
  contract_id uuid not null,
  concept text not null check (length(trim(concept)) between 1 and 240),
  amount_minor bigint not null check (amount_minor >= 0),
  currency char(3) not null default 'COP' check (currency ~ '^[A-Z]{3}$'),
  due_date date not null,
  status text not null default 'pending' check (status in ('pending', 'paid', 'overdue', 'cancelled')),
  paid_at timestamptz,
  payment_method text,
  notes text,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (studio_id, contract_id) references public.contracts(studio_id, id) on delete restrict,
  unique (studio_id, id),
  check ((status = 'paid') = (paid_at is not null))
);
create index payments_studio_due_status_idx on public.payments (studio_id, due_date, id) where status in ('pending', 'overdue');
create index payments_contract_due_idx on public.payments (studio_id, contract_id, due_date, id);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 240),
  venue text,
  event_date date not null,
  soundcheck_time time,
  show_time time,
  capacity integer check (capacity is null or capacity >= 0),
  status text not null default 'scheduled' check (status in ('draft', 'scheduled', 'completed', 'cancelled')),
  contract_id uuid,
  person_id uuid,
  notes text,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (studio_id, id),
  foreign key (studio_id, contract_id) references public.contracts(studio_id, id) on delete restrict,
  foreign key (studio_id, person_id) references public.people(studio_id, id) on delete restrict
);
create index events_studio_date_idx on public.events (studio_id, event_date, id);
create index events_studio_contract_idx on public.events (studio_id, contract_id) where contract_id is not null;

create table public.event_works (
  studio_id uuid not null,
  event_id uuid not null,
  work_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (studio_id, event_id, work_id),
  foreign key (studio_id, event_id) references public.events(studio_id, id) on delete cascade,
  foreign key (studio_id, work_id) references public.works(studio_id, id) on delete cascade
);
create index event_works_work_idx on public.event_works (studio_id, work_id, event_id);

create table public.riders (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null,
  event_id uuid not null,
  pa text,
  monitoring text,
  backline text,
  production text,
  stage_notes text,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (studio_id, event_id) references public.events(studio_id, id) on delete cascade,
  unique (studio_id, id),
  unique (studio_id, event_id)
);
create index riders_studio_updated_idx on public.riders (studio_id, updated_at desc, id);

create table public.rider_microphones (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null,
  rider_id uuid not null,
  name text not null check (length(trim(name)) between 1 and 180),
  quantity smallint not null default 1 check (quantity > 0),
  intended_use text,
  sort_order smallint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (studio_id, rider_id) references public.riders(studio_id, id) on delete cascade,
  unique (studio_id, id)
);
create index rider_microphones_sort_idx on public.rider_microphones (studio_id, rider_id, sort_order, id);

create table public.files (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios(id) on delete cascade,
  storage_path text not null unique,
  file_name text not null check (length(trim(file_name)) between 1 and 255),
  media_type text not null,
  size_bytes bigint not null check (size_bytes > 0),
  uploaded_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (studio_id, id),
  check (storage_path like studio_id::text || '/%')
);
create index files_studio_created_idx on public.files (studio_id, created_at desc, id);

create table public.file_contracts (
  studio_id uuid not null,
  file_id uuid not null,
  contract_id uuid not null,
  primary key (studio_id, file_id, contract_id),
  foreign key (studio_id, file_id) references public.files(studio_id, id) on delete cascade,
  foreign key (studio_id, contract_id) references public.contracts(studio_id, id) on delete cascade
);
create table public.file_works (
  studio_id uuid not null,
  file_id uuid not null,
  work_id uuid not null,
  primary key (studio_id, file_id, work_id),
  foreign key (studio_id, file_id) references public.files(studio_id, id) on delete cascade,
  foreign key (studio_id, work_id) references public.works(studio_id, id) on delete cascade
);
create table public.file_events (
  studio_id uuid not null,
  file_id uuid not null,
  event_id uuid not null,
  primary key (studio_id, file_id, event_id),
  foreign key (studio_id, file_id) references public.files(studio_id, id) on delete cascade,
  foreign key (studio_id, event_id) references public.events(studio_id, id) on delete cascade
);
create index file_contracts_contract_idx on public.file_contracts (studio_id, contract_id, file_id);
create index file_works_work_idx on public.file_works (studio_id, work_id, file_id);
create index file_events_event_idx on public.file_events (studio_id, event_id, file_id);

-- Connection metadata only. Provider credentials/tokens belong in server-side secret storage.
create table public.integration_connections (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios(id) on delete cascade,
  provider text not null check (provider in ('google_calendar', 'whatsapp', 'other')),
  status text not null default 'disconnected' check (status in ('connected', 'disconnected', 'error')),
  external_account_label text,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (studio_id, provider),
  unique (studio_id, id)
);

create table public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid references public.studios(id) on delete set null,
  provider text not null,
  external_event_id text not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  status text not null default 'received' check (status in ('received', 'processed', 'failed', 'ignored')),
  error_code text,
  unique (provider, external_event_id)
);
create index webhook_events_status_received_idx on public.webhook_events (status, received_at, id);

create table public.audit_events (
  id bigint generated always as identity primary key,
  studio_id uuid not null references public.studios(id) on delete restrict,
  actor_id uuid references auth.users(id) on delete set null,
  entity_table text not null,
  entity_id uuid not null,
  action text not null check (action in ('insert', 'update', 'delete')),
  changed_fields text[] not null default '{}',
  occurred_at timestamptz not null default now()
);
create index audit_events_studio_time_idx on public.audit_events (studio_id, occurred_at desc, id);
create index audit_events_entity_idx on public.audit_events (studio_id, entity_table, entity_id, occurred_at desc);

create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function private.prevent_scope_change()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if to_jsonb(new) -> 'studio_id' is distinct from to_jsonb(old) -> 'studio_id' then
    raise exception 'A record cannot be moved between studios' using errcode = '42501';
  end if;
  if to_jsonb(new) ? 'created_by' and to_jsonb(new) -> 'created_by' is distinct from to_jsonb(old) -> 'created_by' then
    raise exception 'Record creator is immutable' using errcode = '42501';
  end if;
  if to_jsonb(new) ? 'uploaded_by' and to_jsonb(new) -> 'uploaded_by' is distinct from to_jsonb(old) -> 'uploaded_by' then
    raise exception 'File uploader is immutable' using errcode = '42501';
  end if;
  return new;
end;
$$;

create or replace function private.is_studio_member(target_studio uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
  select exists (
    select 1 from public.studio_memberships m
    where m.studio_id = target_studio
      and m.user_id = (select auth.uid())
      and m.status = 'active'
  );
$$;

create or replace function private.has_studio_role(target_studio uuid, allowed_roles text[])
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
  select exists (
    select 1 from public.studio_memberships m
    where m.studio_id = target_studio
      and m.user_id = (select auth.uid())
      and m.status = 'active'
      and m.role = any (allowed_roles)
  );
$$;

create or replace function private.can_read_studio_path(folder text)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, private
as $$
begin
  if folder is null or folder !~ '^[0-9a-fA-F-]{36}$' then
    return false;
  end if;
  return private.is_studio_member(folder::uuid);
exception when invalid_text_representation then
  return false;
end;
$$;

create or replace function private.has_studio_role_path(folder text, allowed_roles text[])
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, private
as $$
begin
  if folder is null or folder !~ '^[0-9a-fA-F-]{36}$' then
    return false;
  end if;
  return private.has_studio_role(folder::uuid, allowed_roles);
exception when invalid_text_representation then
  return false;
end;
$$;

create or replace function public.create_studio(studio_name text)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  new_studio_id uuid;
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if studio_name is null or length(trim(studio_name)) not between 1 and 120 then
    raise exception 'Studio name must contain 1 to 120 characters' using errcode = '22023';
  end if;

  insert into public.studios (name, created_by)
  values (trim(studio_name), current_user_id)
  returning id into new_studio_id;

  insert into public.studio_memberships (studio_id, user_id, role)
  values (new_studio_id, current_user_id, 'owner');

  return new_studio_id;
end;
$$;

create or replace function public.accept_studio_invite(invite_id uuid)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  invite_row public.studio_invites%rowtype;
  current_user_id uuid := auth.uid();
  current_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  membership_inserted integer;
begin
  if current_user_id is null or current_email = '' then
    raise exception 'Authenticated account with email required' using errcode = '28000';
  end if;

  select * into invite_row
  from public.studio_invites
  where id = invite_id
    and lower(email) = current_email
    and status = 'pending'
    and expires_at > now()
  for update;

  if not found then
    raise exception 'Invite is invalid or expired' using errcode = '22023';
  end if;

  insert into public.studio_memberships (studio_id, user_id, role)
  values (invite_row.studio_id, current_user_id, invite_row.role)
  on conflict (studio_id, user_id) do nothing;
  get diagnostics membership_inserted = row_count;
  if membership_inserted = 0 then
    raise exception 'Account already has a membership in this studio' using errcode = '23505';
  end if;

  update public.studio_invites
  set status = 'accepted', accepted_at = now()
  where id = invite_row.id;

  return invite_row.studio_id;
end;
$$;

create or replace function private.write_audit_event()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  row_data jsonb;
  previous_data jsonb;
  target_studio uuid;
  target_id uuid;
  fields text[];
begin
  if tg_op = 'DELETE' then
    row_data := to_jsonb(old);
    target_studio := (row_data ->> 'studio_id')::uuid;
    target_id := (row_data ->> 'id')::uuid;
    fields := array(select jsonb_object_keys(row_data) order by 1);
  elsif tg_op = 'INSERT' then
    row_data := to_jsonb(new);
    target_studio := (row_data ->> 'studio_id')::uuid;
    target_id := (row_data ->> 'id')::uuid;
    fields := array(select jsonb_object_keys(row_data) order by 1);
  else
    row_data := to_jsonb(new);
    previous_data := to_jsonb(old);
    target_studio := (row_data ->> 'studio_id')::uuid;
    target_id := (row_data ->> 'id')::uuid;
    select coalesce(array_agg(key order by key), '{}') into fields
    from jsonb_each(row_data) as current_field(key, value)
    where previous_data -> key is distinct from value;
  end if;

  insert into public.audit_events (studio_id, actor_id, entity_table, entity_id, action, changed_fields)
  values (target_studio, auth.uid(), tg_table_name, target_id, lower(tg_op), coalesce(fields, '{}'));
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function private.set_updated_at() from public, anon, authenticated;
revoke all on function private.prevent_scope_change() from public, anon, authenticated;
revoke all on function private.is_studio_member(uuid) from public, anon, authenticated;
revoke all on function private.has_studio_role(uuid, text[]) from public, anon, authenticated;
revoke all on function private.can_read_studio_path(text) from public, anon, authenticated;
revoke all on function private.has_studio_role_path(text, text[]) from public, anon, authenticated;
revoke all on function private.write_audit_event() from public, anon, authenticated;
grant execute on function private.is_studio_member(uuid) to authenticated;
grant execute on function private.has_studio_role(uuid, text[]) to authenticated;
grant execute on function private.can_read_studio_path(text) to authenticated;
grant execute on function private.has_studio_role_path(text, text[]) to authenticated;
revoke all on function public.create_studio(text) from public, anon;
revoke all on function public.accept_studio_invite(uuid) from public, anon;
grant execute on function public.create_studio(text) to authenticated;
grant execute on function public.accept_studio_invite(uuid) to authenticated;

-- Keep timestamps and audit only field names, never old/new field values or PII.
do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'studio_memberships', 'studio_invites', 'people', 'works', 'work_participants', 'contracts',
    'payments', 'events', 'riders', 'rider_microphones', 'files', 'integration_connections'
  ] loop
    execute format('create trigger %I_set_updated_at before update on public.%I for each row execute function private.set_updated_at()', table_name, table_name);
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function private.write_audit_event()', table_name, table_name);
    execute format('create trigger %I_prevent_scope_change before update on public.%I for each row execute function private.prevent_scope_change()', table_name, table_name);
  end loop;
end;
$$;

create trigger studios_set_updated_at before update on public.studios for each row execute function private.set_updated_at();
create trigger studios_prevent_scope_change before update on public.studios for each row execute function private.prevent_scope_change();
create trigger user_preferences_set_updated_at before update on public.user_preferences for each row execute function private.set_updated_at();

-- Every exposed application table is protected. No client role inherits unrestricted table access.
do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'studios', 'studio_memberships', 'studio_invites', 'user_preferences', 'people',
    'works', 'work_participants', 'contracts', 'contract_works', 'payments', 'events',
    'event_works', 'riders', 'rider_microphones', 'files', 'file_contracts', 'file_works',
    'file_events', 'integration_connections', 'webhook_events', 'audit_events'
  ] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('revoke all on table public.%I from anon, authenticated', table_name);
  end loop;
end;
$$;

grant select on public.studios to authenticated;
grant select on public.studio_memberships to authenticated;
grant select, insert, update, delete on public.studio_invites to authenticated;
grant select, insert, update, delete on public.user_preferences to authenticated;
grant select, insert, update, delete on public.people, public.works, public.work_participants,
  public.contracts, public.contract_works, public.payments, public.events, public.event_works,
  public.riders, public.rider_microphones, public.files, public.file_contracts, public.file_works,
  public.file_events to authenticated;
grant select on public.integration_connections, public.audit_events to authenticated;

create policy studios_member_read on public.studios for select to authenticated
  using (private.is_studio_member(id));
create policy studio_memberships_member_read on public.studio_memberships for select to authenticated
  using (user_id = (select auth.uid()) or private.has_studio_role(studio_id, array['owner', 'admin']));

create policy studio_invites_admin_read on public.studio_invites for select to authenticated
  using (private.has_studio_role(studio_id, array['owner', 'admin']) or lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));
create policy studio_invites_admin_insert on public.studio_invites for insert to authenticated
  with check (
    private.has_studio_role(studio_id, array['owner', 'admin'])
    and invited_by = (select auth.uid())
  );
create policy studio_invites_admin_update on public.studio_invites for update to authenticated
  using (private.has_studio_role(studio_id, array['owner', 'admin']) and status = 'pending')
  with check (private.has_studio_role(studio_id, array['owner', 'admin']) and status in ('pending', 'revoked', 'expired'));
create policy studio_invites_admin_delete on public.studio_invites for delete to authenticated
  using (private.has_studio_role(studio_id, array['owner', 'admin']));

create policy user_preferences_self_read on public.user_preferences for select to authenticated
  using (user_id = (select auth.uid()));
create policy user_preferences_self_insert on public.user_preferences for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy user_preferences_self_update on public.user_preferences for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy user_preferences_self_delete on public.user_preferences for delete to authenticated
  using (user_id = (select auth.uid()));

-- Read membership applies uniformly; each entity has explicit write roles.
do $$
declare
  table_name text;
  write_roles text[];
  delete_roles text[];
  actor_column text;
begin
  foreach table_name in array array['people', 'works', 'work_participants', 'contracts', 'contract_works', 'events', 'event_works', 'riders', 'rider_microphones', 'files', 'file_contracts', 'file_works', 'file_events'] loop
    write_roles := case
      when table_name in ('people', 'works', 'work_participants', 'contracts', 'contract_works', 'events', 'event_works') then array['owner', 'admin', 'production']
      when table_name in ('riders', 'rider_microphones') then array['owner', 'admin', 'production', 'technical']
      when table_name in ('files', 'file_contracts', 'file_works', 'file_events') then array['owner', 'admin', 'production', 'finance', 'technical']
      else array['owner', 'admin']
    end;
    actor_column := case
      when table_name = 'files' then 'uploaded_by'
      when table_name in ('people', 'works', 'contracts', 'events', 'riders') then 'created_by'
      else null
    end;
    delete_roles := case
      when table_name in ('work_participants', 'contract_works', 'event_works', 'rider_microphones', 'file_contracts', 'file_works', 'file_events') then write_roles
      else array['owner', 'admin']
    end;

    execute format('create policy %I on public.%I for select to authenticated using (private.is_studio_member(studio_id))', table_name || '_member_read', table_name);
    if actor_column is null then
      execute format('create policy %I on public.%I for insert to authenticated with check (private.has_studio_role(studio_id, %L::text[]))', table_name || '_role_insert', table_name, write_roles);
    else
      execute format('create policy %I on public.%I for insert to authenticated with check (private.has_studio_role(studio_id, %L::text[]) and %I = (select auth.uid()))', table_name || '_role_insert', table_name, write_roles, actor_column);
    end if;
    execute format('create policy %I on public.%I for update to authenticated using (private.has_studio_role(studio_id, %L::text[])) with check (private.has_studio_role(studio_id, %L::text[]))', table_name || '_role_update', table_name, write_roles, write_roles);
    execute format('create policy %I on public.%I for delete to authenticated using (private.has_studio_role(studio_id, %L::text[]))', table_name || '_role_delete', table_name, delete_roles);
  end loop;
end;
$$;

-- Finance can operate on payment rows; all active members can read them.
create policy payments_member_read on public.payments for select to authenticated
  using (private.is_studio_member(studio_id));
create policy payments_finance_insert on public.payments for insert to authenticated
  with check (private.has_studio_role(studio_id, array['owner', 'admin', 'finance']) and created_by = (select auth.uid()));
create policy payments_finance_update on public.payments for update to authenticated
  using (private.has_studio_role(studio_id, array['owner', 'admin', 'finance']))
  with check (private.has_studio_role(studio_id, array['owner', 'admin', 'finance']));
create policy payments_admin_delete on public.payments for delete to authenticated
  using (private.has_studio_role(studio_id, array['owner', 'admin']));

create policy integrations_admin_read on public.integration_connections for select to authenticated
  using (private.has_studio_role(studio_id, array['owner', 'admin']));
create policy audit_admin_read on public.audit_events for select to authenticated
  using (private.has_studio_role(studio_id, array['owner', 'admin']));

-- Private document storage. Paths begin with the owning studio UUID.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'legalmusic-private',
  'legalmusic-private',
  false,
  26214400,
  array['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/jpeg', 'image/png']
)
on conflict (id) do nothing;

create policy legalmusic_files_member_read on storage.objects for select to authenticated
  using (bucket_id = 'legalmusic-private' and private.can_read_studio_path((storage.foldername(name))[1]));
create policy legalmusic_files_role_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'legalmusic-private'
    and private.can_read_studio_path((storage.foldername(name))[1])
    and private.has_studio_role_path((storage.foldername(name))[1], array['owner', 'admin', 'production', 'finance', 'technical'])
  );
create policy legalmusic_files_admin_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'legalmusic-private'
    and private.can_read_studio_path((storage.foldername(name))[1])
    and private.has_studio_role_path((storage.foldername(name))[1], array['owner', 'admin'])
  );
