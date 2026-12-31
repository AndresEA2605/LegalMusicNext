begin;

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
    studio.contact_email as studio_contact_email,
    studio.contact_phone as studio_contact_phone,
    studio.brand_location as studio_brand_location,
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
    'is_counterparty', (contract_row.person_id = contract_row.collaborator_person_id),
    'studio_contact', jsonb_build_object(
      'email', nullif(contract_row.studio_contact_email, ''),
      'phone', nullif(contract_row.studio_contact_phone, ''),
      'location', nullif(contract_row.studio_brand_location, '')
    ),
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
    'payments', case
      when contract_row.person_id = contract_row.collaborator_person_id then coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', payment.id,
          'concept', payment.concept,
          'amount_minor', payment.amount_minor,
          'currency', payment.currency,
          'due_date', payment.due_date,
          'paid_at', payment.paid_at,
          'payment_method', payment.payment_method,
          'notes', payment.notes,
          'status', case
            when payment.status <> 'paid' and (payment.status = 'overdue' or payment.due_date < current_date) then 'overdue'
            else payment.status
          end
        ) order by payment.due_date asc, payment.id)
        from public.payments as payment
        where payment.studio_id = contract_row.studio_id
          and payment.contract_id = contract_row.id
          and payment.status in ('pending', 'overdue', 'paid')
      ), '[]'::jsonb)
      else '[]'::jsonb
    end,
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
        'studio_id', rows.studio_id,
        'studio_name', rows.studio_name,
        'studio_contact_email', rows.studio_contact_email,
        'studio_contact_phone', rows.studio_contact_phone,
        'contract_id', rows.contract_id,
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
        select
          membership.studio_id,
          studio.name as studio_name,
          nullif(studio.contact_email, '') as studio_contact_email,
          nullif(studio.contact_phone, '') as studio_contact_phone,
          contract.id as contract_id,
          contract.title as contract_title,
          payment.id,
          payment.concept,
          payment.amount_minor,
          payment.currency,
          payment.due_date,
          payment.paid_at,
          payment.payment_method,
          payment.notes,
          payment.status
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

create or replace function public.get_personal_events()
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
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', rows.id,
        'studio_id', rows.studio_id,
        'studio_name', rows.studio_name,
        'name', rows.name,
        'status', rows.status,
        'event_date', rows.event_date,
        'soundcheck_time', rows.soundcheck_time,
        'show_time', rows.show_time,
        'venue', rows.venue,
        'capacity', rows.capacity,
        'notes', rows.notes,
        'contact', rows.contact,
        'studio_contact', rows.studio_contact,
        'works', rows.works,
        'rider', rows.rider
      ) order by rows.event_date asc, rows.show_time asc nulls last, rows.name)
      from (
        select distinct on (membership.studio_id, event.id)
          event.id,
          membership.studio_id,
          studio.name as studio_name,
          event.name,
          event.status,
          event.event_date,
          event.soundcheck_time,
          event.show_time,
          event.venue,
          event.capacity,
          event.notes,
          (
            select jsonb_build_object(
              'display_name', person.display_name,
              'company_name', person.company_name,
              'phone', person.phone,
              'whatsapp', case
                when person.whatsapp_same_as_phone then person.phone
                else coalesce(nullif(person.whatsapp, ''), person.phone)
              end,
              'email', person.email
            )
            from public.people as person
            where person.studio_id = event.studio_id
              and person.id = event.person_id
          ) as contact,
          jsonb_build_object(
            'email', nullif(studio.contact_email, ''),
            'phone', nullif(studio.contact_phone, ''),
            'location', nullif(studio.brand_location, '')
          ) as studio_contact,
          coalesce((
            select jsonb_agg(jsonb_build_object('id', work.id, 'title', work.title) order by work.title)
            from public.event_works as event_work
            join public.works as work
              on work.studio_id = event_work.studio_id and work.id = event_work.work_id
            where event_work.studio_id = event.studio_id
              and event_work.event_id = event.id
              and (
                event.person_id = membership.person_id
                or exists (
                  select 1 from public.contracts as contract
                  where contract.studio_id = event.studio_id
                    and contract.id = event.contract_id
                    and contract.person_id = membership.person_id
                )
                or exists (
                  select 1 from public.work_participants as participant
                  where participant.studio_id = event_work.studio_id
                    and participant.work_id = event_work.work_id
                    and participant.person_id = membership.person_id
                )
              )
          ), '[]'::jsonb) as works,
          (
            select jsonb_build_object(
              'pa', rider.pa,
              'monitoring', rider.monitoring,
              'backline', rider.backline,
              'production', rider.production,
              'stage_notes', rider.stage_notes,
              'microphones', coalesce((
                select jsonb_agg(jsonb_build_object(
                  'name', mic.name,
                  'quantity', mic.quantity,
                  'intended_use', mic.intended_use
                ) order by mic.sort_order, mic.name)
                from public.rider_microphones as mic
                where mic.studio_id = rider.studio_id
                  and mic.rider_id = rider.id
              ), '[]'::jsonb)
            )
            from public.riders as rider
            where rider.studio_id = event.studio_id
              and rider.event_id = event.id
            limit 1
          ) as rider
        from public.studio_memberships as membership
        join public.studios as studio on studio.id = membership.studio_id
        join public.events as event on event.studio_id = membership.studio_id
        where membership.user_id = current_user_id
          and membership.role = 'collaborator'
          and membership.status = 'active'
          and membership.person_id is not null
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
        limit 200
      ) as rows
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_personal_events() from public, anon;
grant execute on function public.get_personal_events() to authenticated;

commit;
