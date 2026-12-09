create table public.collaborator_request_messages (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.collaborator_requests(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  message text not null check (length(trim(message)) between 1 and 4000),
  created_at timestamptz not null default now()
);

create index collaborator_request_messages_thread_created_idx
  on public.collaborator_request_messages (request_id, created_at, id);

alter table public.collaborator_request_messages enable row level security;
revoke all on public.collaborator_request_messages from anon, authenticated;
grant select, insert on public.collaborator_request_messages to authenticated;

create policy collaborator_request_messages_read on public.collaborator_request_messages
  for select to authenticated using (
    exists (
      select 1
      from public.collaborator_requests as request
      where request.id = collaborator_request_messages.request_id
        and (
          request.user_id = (select auth.uid())
          or private.has_studio_role(request.studio_id, array['owner', 'admin'])
        )
    )
  );

create policy collaborator_request_messages_insert on public.collaborator_request_messages
  for insert to authenticated with check (
    sender_id = (select auth.uid())
    and exists (
      select 1
      from public.collaborator_requests as request
      where request.id = collaborator_request_messages.request_id
        and (
          request.user_id = (select auth.uid())
          or private.has_studio_role(request.studio_id, array['owner', 'admin'])
        )
    )
  );

create or replace function public.get_personal_works()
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
    'works', coalesce((
      select jsonb_agg(jsonb_build_object(
        'studio_id', rows.studio_id,
        'work_id', rows.work_id,
        'studio_name', rows.studio_name,
        'title', rows.title,
        'status', rows.status,
        'roles', rows.roles,
        'composition_percentage', rows.composition_percentage,
        'lyrics_percentage', rows.lyrics_percentage,
        'publishing_percentage', rows.publishing_percentage,
        'master_percentage', rows.master_percentage,
        'audio_drive_url', rows.audio_drive_url,
        'has_audio', rows.has_audio
      ) order by rows.studio_name, rows.title)
      from (
        select distinct on (membership.studio_id, work.id)
          membership.studio_id, work.id as work_id, studio.name as studio_name,
          work.title, work.status, participant.roles,
          participant.composition_percentage, participant.lyrics_percentage,
          participant.publishing_percentage, participant.master_percentage,
          work.audio_drive_url,
          nullif(btrim(work.audio_drive_url), '') is not null or exists (
            select 1
            from public.file_works as file_work
            join public.files as file
              on file.studio_id = file_work.studio_id and file.id = file_work.file_id
            where file_work.studio_id = work.studio_id
              and file_work.work_id = work.id
              and file.media_type like 'audio/%'
          ) as has_audio
        from public.studio_memberships as membership
        join public.studios as studio on studio.id = membership.studio_id
        join public.work_participants as participant
          on participant.studio_id = membership.studio_id
          and participant.person_id = membership.person_id
        join public.works as work
          on work.studio_id = participant.studio_id and work.id = participant.work_id
        where membership.user_id = current_user_id
          and membership.role = 'collaborator'
          and membership.status = 'active'
        order by membership.studio_id, work.id
        limit 500
      ) as rows
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_personal_works() from public, anon;
grant execute on function public.get_personal_works() to authenticated;

create or replace function public.get_personal_contract_details(target_contract_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  contract_row record;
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

  select distinct on (contract.studio_id, contract.id)
    contract.id, contract.studio_id, studio.name as studio_name,
    contract.title, contract.contract_type, contract.status,
    contract.amount_minor, contract.currency, contract.start_date, contract.end_date,
    contract.description, contract.payment_frequency, contract.person_id,
    membership.person_id as collaborator_person_id
  into contract_row
  from public.studio_memberships as membership
  join public.studios as studio on studio.id = membership.studio_id
  join public.contracts as contract on contract.studio_id = membership.studio_id
  where membership.user_id = current_user_id
    and membership.role = 'collaborator'
    and membership.status = 'active'
    and membership.person_id is not null
    and contract.id = target_contract_id
    and (
      contract.person_id = membership.person_id
      or exists (
        select 1
        from public.contract_works as contract_work
        join public.work_participants as participant
          on participant.studio_id = contract_work.studio_id
          and participant.work_id = contract_work.work_id
        where contract_work.studio_id = membership.studio_id
          and contract_work.contract_id = contract.id
          and participant.person_id = membership.person_id
      )
    )
  order by contract.studio_id, contract.id;

  if not found then
    raise exception 'No tienes acceso a este contrato.' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'id', contract_row.id,
    'studio_id', contract_row.studio_id,
    'studio_name', contract_row.studio_name,
    'title', contract_row.title,
    'contract_type', contract_row.contract_type,
    'status', contract_row.status,
    'amount_minor', case when contract_row.person_id = contract_row.collaborator_person_id then contract_row.amount_minor else null end,
    'currency', case when contract_row.person_id = contract_row.collaborator_person_id then contract_row.currency else null end,
    'start_date', contract_row.start_date,
    'end_date', contract_row.end_date,
    'description', case when contract_row.person_id = contract_row.collaborator_person_id then contract_row.description else null end,
    'payment_frequency', case when contract_row.person_id = contract_row.collaborator_person_id then contract_row.payment_frequency else null end,
    'works', coalesce((
      select jsonb_agg(jsonb_build_object('title', work.title) order by work.title)
      from public.contract_works as contract_work
      join public.works as work
        on work.studio_id = contract_work.studio_id and work.id = contract_work.work_id
      where contract_work.studio_id = contract_row.studio_id
        and contract_work.contract_id = contract_row.id
        and (
          contract_row.person_id = contract_row.collaborator_person_id
          or exists (
            select 1 from public.work_participants as participant
            where participant.studio_id = contract_work.studio_id
              and participant.work_id = contract_work.work_id
              and participant.person_id = contract_row.collaborator_person_id
          )
        )
    ), '[]'::jsonb),
    'documents', case
      when contract_row.person_id = contract_row.collaborator_person_id then coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', file.id,
          'storage_path', file.storage_path,
          'file_name', file.file_name,
          'media_type', file.media_type,
          'size_bytes', file.size_bytes
        ) order by file.created_at desc)
        from public.file_contracts as file_contract
        join public.files as file
          on file.studio_id = file_contract.studio_id and file.id = file_contract.file_id
        where file_contract.studio_id = contract_row.studio_id
          and file_contract.contract_id = contract_row.id
      ), '[]'::jsonb)
      else '[]'::jsonb
    end
  );
end;
$$;

revoke all on function public.get_personal_contract_details(uuid) from public, anon;
grant execute on function public.get_personal_contract_details(uuid) to authenticated;

create or replace function private.can_read_personal_contract_file(target_path text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
  select exists (
    select 1
    from public.files as file
    join public.file_contracts as file_contract
      on file_contract.studio_id = file.studio_id and file_contract.file_id = file.id
    join public.contracts as contract
      on contract.studio_id = file_contract.studio_id and contract.id = file_contract.contract_id
    join public.studio_memberships as membership
      on membership.studio_id = contract.studio_id and membership.person_id = contract.person_id
    where file.storage_path = target_path
      and membership.user_id = (select auth.uid())
      and membership.role = 'collaborator'
      and membership.status = 'active'
  );
$$;

revoke all on function private.can_read_personal_contract_file(text) from public, anon;
grant execute on function private.can_read_personal_contract_file(text) to authenticated;

create policy legalmusic_files_personal_contract_read on storage.objects
  for select to authenticated using (
    bucket_id = 'legalmusic-private'
    and private.can_read_personal_contract_file(name)
  );

create or replace function public.get_work_audio_access(target_work_id uuid, target_file_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  work_row record;
  audio_row record;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select work.id, work.studio_id, work.audio_drive_url
  into work_row
  from public.works as work
  where work.id = target_work_id
    and (
      private.has_studio_role(work.studio_id, array['owner', 'admin', 'production', 'finance', 'technical', 'viewer'])
      or exists (
        select 1
        from public.studio_memberships as membership
        join public.work_participants as participant
          on participant.studio_id = membership.studio_id
          and participant.person_id = membership.person_id
        where membership.studio_id = work.studio_id
          and membership.user_id = current_user_id
          and membership.role = 'collaborator'
          and membership.status = 'active'
          and participant.work_id = work.id
      )
    );

  if not found then
    raise exception 'No tienes acceso a esta obra.' using errcode = '42501';
  end if;

  select file.id, file.storage_path, file.file_name
  into audio_row
  from public.file_works as file_work
  join public.files as file
    on file.studio_id = file_work.studio_id and file.id = file_work.file_id
  where file_work.studio_id = work_row.studio_id
    and file_work.work_id = work_row.id
    and file.media_type like 'audio/%'
    and (target_file_id is null or file.id = target_file_id)
  order by file.created_at desc
  limit 1;

  if target_file_id is not null and not found then
    raise exception 'El audio no está vinculado a esta obra.' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'work_id', work_row.id,
    'studio_id', work_row.studio_id,
    'audio_drive_url', work_row.audio_drive_url,
    'file_id', audio_row.id,
    'storage_path', audio_row.storage_path,
    'file_name', audio_row.file_name
  );
end;
$$;

revoke all on function public.get_work_audio_access(uuid, uuid) from public, anon;
grant execute on function public.get_work_audio_access(uuid, uuid) to authenticated;

create or replace function private.can_read_linked_work_audio(target_path text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
  select exists (
    select 1
    from public.files as file
    join public.file_works as file_work
      on file_work.studio_id = file.studio_id and file_work.file_id = file.id
    join public.work_participants as participant
      on participant.studio_id = file_work.studio_id and participant.work_id = file_work.work_id
    join public.studio_memberships as membership
      on membership.studio_id = participant.studio_id and membership.person_id = participant.person_id
    where file.storage_path = target_path
      and file.media_type like 'audio/%'
      and membership.user_id = (select auth.uid())
      and membership.role = 'collaborator'
      and membership.status = 'active'
  );
$$;

revoke all on function private.can_read_linked_work_audio(text) from public, anon;
grant execute on function private.can_read_linked_work_audio(text) to authenticated;

create policy legalmusic_files_linked_artist_audio_read on storage.objects
  for select to authenticated using (
    bucket_id = 'legalmusic-private'
    and private.can_read_linked_work_audio(name)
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
        'id', rows.id,
        'studio_name', rows.studio_name,
        'contract_title', rows.contract_title,
        'concept', rows.concept,
        'amount_minor', rows.amount_minor,
        'currency', rows.currency,
        'due_date', rows.due_date,
        'paid_at', rows.paid_at,
        'payment_method', rows.payment_method,
        'notes', rows.notes,
        'status', case
          when rows.status <> 'paid' and (rows.status = 'overdue' or rows.due_date < current_date) then 'overdue'
          else rows.status
        end
      ) order by rows.due_date desc, rows.id)
      from (
        select studio.name as studio_name, contract.title as contract_title, payment.id,
          payment.concept, payment.amount_minor, payment.currency, payment.due_date,
          payment.paid_at, payment.payment_method, payment.notes, payment.status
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
