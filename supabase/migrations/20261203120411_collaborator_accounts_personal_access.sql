create table public.user_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9][a-z0-9._-]{2,29}$'),
  account_type text not null default 'studio_manager' check (account_type in ('studio_manager', 'collaborator')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.user_profiles enable row level security;
revoke all on table public.user_profiles from anon, authenticated;
grant select on public.user_profiles to authenticated;
create policy user_profiles_self_read on public.user_profiles
  for select to authenticated using (user_id = (select auth.uid()));
create trigger user_profiles_set_updated_at before update on public.user_profiles
  for each row execute function private.set_updated_at();

create or replace function private.create_user_profile()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  requested_username text := lower(trim(coalesce(new.raw_user_meta_data ->> 'username', '')));
  requested_type text := coalesce(new.raw_user_meta_data ->> 'account_type', 'studio_manager');
begin
  if requested_username !~ '^[a-z0-9][a-z0-9._-]{2,29}$' then
    raise exception 'El usuario debe tener entre 3 y 30 caracteres: letras minúsculas, números, punto, guion o guion bajo.' using errcode = '22023';
  end if;
  if requested_type not in ('studio_manager', 'collaborator') then
    raise exception 'Tipo de cuenta inválido.' using errcode = '22023';
  end if;

  insert into public.user_profiles (user_id, username, account_type)
  values (new.id, requested_username, requested_type);
  return new;
end;
$$;

create trigger auth_user_profile_after_insert
  after insert on auth.users
  for each row execute function private.create_user_profile();

insert into public.user_profiles (user_id, username, account_type)
select
  u.id,
  'usuario_' || substr(replace(u.id::text, '-', ''), 1, 22),
  'studio_manager'
from auth.users as u
where not exists (select 1 from public.user_profiles p where p.user_id = u.id)
on conflict (user_id) do nothing;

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
  if not exists (
    select 1 from public.user_profiles
    where user_id = current_user_id and account_type = 'studio_manager'
  ) then
    raise exception 'Las cuentas colaboradoras no pueden crear estudios.' using errcode = '42501';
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

alter table public.studio_memberships
  drop constraint studio_memberships_role_check,
  add constraint studio_memberships_role_check
    check (role in ('owner', 'admin', 'production', 'finance', 'technical', 'viewer', 'collaborator'));
alter table public.studio_memberships add column person_id uuid;
alter table public.studio_memberships
  add constraint studio_memberships_person_fk
  foreign key (studio_id, person_id) references public.people(studio_id, id) on delete set null (person_id);
create index studio_memberships_collaborator_person_idx
  on public.studio_memberships (studio_id, person_id)
  where role = 'collaborator' and status = 'active';

alter table public.studio_invites
  drop constraint studio_invites_role_check,
  add constraint studio_invites_role_check
    check (role in ('admin', 'production', 'finance', 'technical', 'viewer', 'collaborator')),
  add column invitee_user_id uuid references auth.users(id) on delete cascade,
  add column person_id uuid;
alter table public.studio_invites
  add constraint studio_invites_person_fk
  foreign key (studio_id, person_id) references public.people(studio_id, id) on delete set null (person_id);
create index studio_invites_invitee_status_idx
  on public.studio_invites (invitee_user_id, status, expires_at);

drop policy studio_invites_admin_read on public.studio_invites;
create policy studio_invites_admin_read on public.studio_invites for select to authenticated
  using (
    private.has_studio_role(studio_id, array['owner', 'admin'])
    or lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    or invitee_user_id = (select auth.uid())
  );

create or replace function public.invite_studio_collaborator(
  p_studio_id uuid,
  p_username text,
  p_person_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, auth
as $$
declare
  target_user_id uuid;
  target_email text;
  target_account_type text;
  invite_id uuid;
  normalized_username text := lower(trim(coalesce(p_username, '')));
begin
  if auth.uid() is null or not private.has_studio_role(p_studio_id, array['owner', 'admin']) then
    raise exception 'No tienes permiso para invitar colaboradores a este estudio.' using errcode = '42501';
  end if;
  if normalized_username !~ '^[a-z0-9][a-z0-9._-]{2,29}$' then
    raise exception 'Escribe un nombre de usuario válido.' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.people
    where studio_id = p_studio_id and id = p_person_id
  ) then
    raise exception 'Selecciona el contacto de este estudio que corresponde al colaborador.' using errcode = '22023';
  end if;

  select profile.user_id, lower(auth_user.email), profile.account_type
  into target_user_id, target_email, target_account_type
  from public.user_profiles as profile
  join auth.users as auth_user on auth_user.id = profile.user_id
  where profile.username = normalized_username;
  if not found or target_email is null then
    raise exception 'No encontramos una cuenta con ese usuario.' using errcode = '22023';
  end if;
  if target_account_type <> 'collaborator' then
    raise exception 'Ese usuario tiene una cuenta de estudio. Solo se puede invitar una cuenta colaboradora.' using errcode = '22023';
  end if;
  if target_user_id = auth.uid() then
    raise exception 'No puedes invitar tu propia cuenta como colaborador.' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.studio_memberships
    where studio_id = p_studio_id and user_id = target_user_id and status = 'active'
  ) then
    raise exception 'Esa cuenta ya tiene acceso a este estudio.' using errcode = '23505';
  end if;

  insert into public.studio_invites (
    studio_id, email, invitee_user_id, person_id, role, invited_by, expires_at
  )
  values (
    p_studio_id, target_email, target_user_id, p_person_id, 'collaborator', auth.uid(), now() + interval '7 days'
  )
  on conflict (studio_id, email) where status = 'pending'
  do update set
    invitee_user_id = excluded.invitee_user_id,
    person_id = excluded.person_id,
    role = excluded.role,
    invited_by = excluded.invited_by,
    expires_at = excluded.expires_at
  returning id into invite_id;

  return jsonb_build_object('id', invite_id, 'username', normalized_username, 'status', 'pending');
end;
$$;

revoke all on function public.invite_studio_collaborator(uuid, text, uuid) from public, anon;
grant execute on function public.invite_studio_collaborator(uuid, text, uuid) to authenticated;

create or replace function public.accept_pending_studio_invites()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  current_user_id uuid := auth.uid();
  current_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  invite_row public.studio_invites%rowtype;
  accepted_count integer := 0;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not exists (
    select 1 from public.user_profiles
    where user_id = current_user_id and account_type = 'collaborator'
  ) then
    raise exception 'Esta función es solo para cuentas colaboradoras.' using errcode = '42501';
  end if;

  for invite_row in
    select *
    from public.studio_invites
    where status = 'pending'
      and expires_at > now()
      and (invitee_user_id = current_user_id or (invitee_user_id is null and lower(email) = current_email))
    for update
  loop
    if invite_row.role <> 'collaborator' or invite_row.person_id is null then
      raise exception 'La invitación no tiene un perfil colaborador válido.' using errcode = '42501';
    end if;
    insert into public.studio_memberships (studio_id, user_id, role, person_id)
    values (invite_row.studio_id, current_user_id, invite_row.role, invite_row.person_id)
    on conflict (studio_id, user_id) do nothing;

    update public.studio_invites
    set status = 'accepted', accepted_at = now()
    where id = invite_row.id;
    accepted_count := accepted_count + 1;
  end loop;

  return accepted_count;
end;
$$;

revoke all on function public.accept_pending_studio_invites() from public, anon;
grant execute on function public.accept_pending_studio_invites() to authenticated;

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
  current_account_type text;
  membership_inserted integer;
begin
  if current_user_id is null or current_email = '' then
    raise exception 'Authenticated account with email required' using errcode = '28000';
  end if;

  select account_type into current_account_type
  from public.user_profiles
  where user_id = current_user_id;

  select * into invite_row
  from public.studio_invites
  where id = invite_id
    and lower(email) = current_email
    and status = 'pending'
    and expires_at > now()
  for update;

  if not found or (invite_row.invitee_user_id is not null and invite_row.invitee_user_id <> current_user_id) then
    raise exception 'Invite is invalid or expired' using errcode = '22023';
  end if;
  if invite_row.role = 'collaborator'
    and (current_account_type is distinct from 'collaborator' or invite_row.person_id is null) then
    raise exception 'La invitación colaboradora no tiene un perfil vinculado válido.' using errcode = '42501';
  end if;
  if current_account_type = 'collaborator' and invite_row.role <> 'collaborator' then
    raise exception 'Las cuentas colaboradoras solo pueden aceptar invitaciones colaboradoras.' using errcode = '42501';
  end if;

  insert into public.studio_memberships (studio_id, user_id, role, person_id)
  values (invite_row.studio_id, current_user_id, invite_row.role, invite_row.person_id)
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

revoke all on function public.accept_studio_invite(uuid) from public, anon;
grant execute on function public.accept_studio_invite(uuid) to authenticated;

create or replace function public.get_personal_dashboard()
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
    'studios', coalesce((
      select jsonb_agg(jsonb_build_object(
        'studio_id', membership.studio_id,
        'studio_name', studio.name,
        'person_name', person.display_name
      ) order by studio.name)
      from public.studio_memberships as membership
      join public.studios as studio on studio.id = membership.studio_id
      join public.people as person
        on person.studio_id = membership.studio_id and person.id = membership.person_id
      where membership.user_id = current_user_id
        and membership.role = 'collaborator'
        and membership.status = 'active'
    ), '[]'::jsonb),
    'works', coalesce((
      select jsonb_agg(jsonb_build_object(
        'studio_id', rows.studio_id,
        'studio_name', rows.studio_name,
        'title', rows.title,
        'status', rows.status,
        'roles', rows.roles,
        'composition_percentage', rows.composition_percentage,
        'lyrics_percentage', rows.lyrics_percentage,
        'publishing_percentage', rows.publishing_percentage,
        'master_percentage', rows.master_percentage
      ) order by rows.studio_name, rows.title)
      from (
        select membership.studio_id, studio.name as studio_name, work.title, work.status,
          participant.roles, participant.composition_percentage, participant.lyrics_percentage,
          participant.publishing_percentage, participant.master_percentage
        from public.studio_memberships as membership
        join public.studios as studio on studio.id = membership.studio_id
        join public.work_participants as participant
          on participant.studio_id = membership.studio_id and participant.person_id = membership.person_id
        join public.works as work
          on work.studio_id = participant.studio_id and work.id = participant.work_id
        where membership.user_id = current_user_id
          and membership.role = 'collaborator'
          and membership.status = 'active'
        order by studio.name, work.title
        limit 100
      ) as rows
    ), '[]'::jsonb),
    'contracts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'studio_id', rows.studio_id,
        'studio_name', rows.studio_name,
        'id', rows.id,
        'title', rows.title,
        'contract_type', rows.contract_type,
        'status', rows.status,
        'amount_minor', rows.amount_minor,
        'currency', rows.currency,
        'start_date', rows.start_date,
        'end_date', rows.end_date,
        'my_role', rows.my_role
      ) order by rows.updated_at desc, rows.id)
      from (
        select distinct on (membership.studio_id, contract.id)
          membership.studio_id, studio.name as studio_name, contract.id, contract.title,
          contract.contract_type, contract.status,
          case when contract.person_id = membership.person_id then contract.amount_minor end as amount_minor,
          case when contract.person_id = membership.person_id then contract.currency end as currency,
          contract.start_date, contract.end_date, contract.updated_at,
          case when contract.person_id = membership.person_id then 'Contraparte' else 'Participación en obra' end as my_role
        from public.studio_memberships as membership
        join public.studios as studio on studio.id = membership.studio_id
        join public.contracts as contract on contract.studio_id = membership.studio_id
        where membership.user_id = current_user_id
          and membership.role = 'collaborator'
          and membership.status = 'active'
          and (
            contract.person_id = membership.person_id
            or exists (
              select 1 from public.contract_works as contract_work
              join public.work_participants as participant
                on participant.studio_id = contract_work.studio_id
                and participant.work_id = contract_work.work_id
              where contract_work.studio_id = membership.studio_id
                and contract_work.contract_id = contract.id
                and participant.person_id = membership.person_id
            )
          )
        order by membership.studio_id, contract.id, contract.updated_at desc
        limit 100
      ) as rows
    ), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'studio_name', rows.studio_name,
        'contract_title', rows.contract_title,
        'concept', rows.concept,
        'amount_minor', rows.amount_minor,
        'currency', rows.currency,
        'due_date', rows.due_date,
        'status', case when rows.status = 'overdue' or rows.due_date < current_date then 'overdue' else rows.status end
      ) order by rows.due_date, rows.id)
      from (
        select studio.name as studio_name, contract.title as contract_title, payment.id,
          payment.concept, payment.amount_minor, payment.currency, payment.due_date, payment.status
        from public.studio_memberships as membership
        join public.studios as studio on studio.id = membership.studio_id
        join public.contracts as contract
          on contract.studio_id = membership.studio_id and contract.person_id = membership.person_id
        join public.payments as payment
          on payment.studio_id = contract.studio_id and payment.contract_id = contract.id
        where membership.user_id = current_user_id
          and membership.role = 'collaborator'
          and membership.status = 'active'
          and payment.status in ('pending', 'overdue')
        order by payment.due_date, payment.id
        limit 25
      ) as rows
    ), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'studio_name', rows.studio_name,
        'name', rows.name,
        'event_date', rows.event_date,
        'show_time', rows.show_time,
        'venue', rows.venue
      ) order by rows.event_date, rows.name)
      from (
        select distinct on (membership.studio_id, event.id)
          studio.name as studio_name, event.id, event.name, event.event_date, event.show_time, event.venue
        from public.studio_memberships as membership
        join public.studios as studio on studio.id = membership.studio_id
        join public.events as event on event.studio_id = membership.studio_id
        where membership.user_id = current_user_id
          and membership.role = 'collaborator'
          and membership.status = 'active'
          and (
            event.person_id = membership.person_id
            or exists (
              select 1 from public.contracts as contract
              where contract.studio_id = event.studio_id
                and contract.id = event.contract_id
                and contract.person_id = membership.person_id
            )
            or exists (
              select 1 from public.event_works as event_work
              join public.work_participants as participant
                on participant.studio_id = event_work.studio_id
                and participant.work_id = event_work.work_id
              where event_work.studio_id = event.studio_id
                and event_work.event_id = event.id
                and participant.person_id = membership.person_id
            )
          )
        order by membership.studio_id, event.id
        limit 100
      ) as rows
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_personal_dashboard() from public, anon;
grant execute on function public.get_personal_dashboard() to authenticated;

create or replace function public.get_studio_dashboard(p_studio_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_studio_id is null or not private.has_studio_role(p_studio_id, array['owner', 'admin', 'production', 'finance', 'technical', 'viewer']) then
    raise exception 'No tienes acceso al dashboard administrativo de este estudio.' using errcode = '42501';
  end if;
  return (
  select jsonb_build_object(
    'counts', jsonb_build_object(
      'people', (select count(*) from public.people where studio_id = p_studio_id),
      'works', (select count(*) from public.works where studio_id = p_studio_id),
      'contracts', (select count(*) from public.contracts where studio_id = p_studio_id),
      'events', (select count(*) from public.events where studio_id = p_studio_id),
      'payments', (select count(*) from public.payments where studio_id = p_studio_id),
      'riders', (select count(*) from public.riders where studio_id = p_studio_id)
    ),
    'active_contracts', (
      select count(*) from public.contracts
      where studio_id = p_studio_id and status in ('firmado', 'en_ejecucion')
    ),
    'outstanding_by_currency', coalesce((
      select jsonb_agg(jsonb_build_object('currency', due.currency, 'amount_minor', due.amount_minor) order by due.currency)
      from (
        select currency, sum(amount_minor) as amount_minor
        from public.payments
        where studio_id = p_studio_id and status in ('pending', 'overdue')
        group by currency
      ) as due
    ), '[]'::jsonb),
    'upcoming_payments', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', priority.id, 'contract_id', priority.contract_id, 'title', priority.title,
          'concept', priority.concept, 'amount_minor', priority.amount_minor,
          'currency', priority.currency, 'due_date', priority.due_date, 'status', priority.status
        ) order by (priority.status = 'overdue') desc, priority.due_date, priority.id
      )
      from (
        select payment.id, payment.contract_id, contract.title, payment.concept,
          payment.amount_minor, payment.currency, payment.due_date,
          case when payment.status = 'overdue' or payment.due_date < current_date then 'overdue' else 'pending' end as status
        from public.payments as payment
        join public.contracts as contract
          on contract.studio_id = payment.studio_id and contract.id = payment.contract_id
        where payment.studio_id = p_studio_id and payment.status in ('pending', 'overdue')
        order by (payment.status = 'overdue' or payment.due_date < current_date) desc, payment.due_date, payment.id
        limit 5
      ) as priority
    ), '[]'::jsonb),
    'recent_contracts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', recent.id, 'title', recent.title, 'category', recent.contract_type, 'status', recent.status,
        'amount_minor', recent.amount_minor, 'collected_minor', coalesce(payments.collected_minor, 0),
        'currency', recent.currency, 'next_payment_date', payments.next_payment_date
      ) order by recent.updated_at desc, recent.id)
      from (
        select id, title, contract_type, status, amount_minor, currency, updated_at
        from public.contracts where studio_id = p_studio_id order by updated_at desc, id limit 3
      ) as recent
      left join lateral (
        select sum(amount_minor) filter (where status = 'paid' and currency = recent.currency) as collected_minor,
          min(due_date) filter (where status in ('pending', 'overdue') and currency = recent.currency) as next_payment_date
        from public.payments where studio_id = p_studio_id and contract_id = recent.id
      ) as payments on true
    ), '[]'::jsonb),
    'next_event', (
      select jsonb_build_object('name', name, 'event_date', event_date, 'show_time', show_time, 'venue', venue)
      from public.events where studio_id = p_studio_id and event_date >= current_date and status not in ('draft', 'cancelled')
      order by event_date, show_time nulls last, id limit 1
    )
  ));
end;
$$;

revoke all on function public.get_studio_dashboard(uuid) from public, anon;
grant execute on function public.get_studio_dashboard(uuid) to authenticated;
