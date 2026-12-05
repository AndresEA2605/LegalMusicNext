begin;

-- Keep every work, contract, and event linked to the collaborator's active studio profiles.
-- Membership person_id is the identity link; all participant roles are included.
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
      ) as rows
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_personal_dashboard() from public, anon;
grant execute on function public.get_personal_dashboard() to authenticated;

commit;
