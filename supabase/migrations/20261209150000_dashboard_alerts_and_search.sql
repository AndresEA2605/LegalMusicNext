-- Dashboard accionable: alertas, flujo de caja con historial y búsqueda global.
-- Una sola llamada sigue alimentando el panel para cuidar el plan Free/Nano.

create or replace function public.get_studio_dashboard(p_studio_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_studio_id is null
    or not private.has_studio_role(p_studio_id, array['owner', 'admin', 'production', 'finance', 'technical', 'viewer']) then
    raise exception 'No tienes acceso a este estudio.' using errcode = '42501';
  end if;

  return (
  select jsonb_build_object(
    'counts', jsonb_build_object(
      'people', (select count(*) from public.people where studio_id = p_studio_id),
      'works', (select count(*) from public.works where studio_id = p_studio_id),
      'contracts', (select count(*) from public.contracts where studio_id = p_studio_id),
      'events', (select count(*) from public.events where studio_id = p_studio_id),
      'payments', (select count(*) from public.payments where studio_id = p_studio_id),
      'riders', (select count(*) from public.riders where studio_id = p_studio_id),
      'accounts_payable', (select count(*) from public.accounts_payable where studio_id = p_studio_id)
    ),
    'alerts', jsonb_build_object(
      'unsigned_contracts', (
        select count(*) from public.contracts
        where studio_id = p_studio_id and status = 'borrador'
      ),
      'incomplete_splits', (
        select count(*) from (
          select work.id
          from public.works as work
          left join public.work_participants as participant
            on participant.studio_id = work.studio_id and participant.work_id = work.id
          where work.studio_id = p_studio_id
          group by work.id
          having count(participant.id) > 0
            and coalesce(sum(participant.composition_percentage), 0) <> 100
        ) as incomplete
      ),
      'overdue_payments', (
        select count(*) from public.payments
        where studio_id = p_studio_id
          and status in ('pending', 'overdue')
          and due_date < current_date
      ),
      'missing_documents', (
        select count(*) from public.contracts as contract
        where contract.studio_id = p_studio_id
          and not exists (
            select 1 from public.file_contracts as file_link
            where file_link.studio_id = contract.studio_id
              and file_link.contract_id = contract.id
          )
      )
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
    'accounts_receivable_by_currency', coalesce((
      select jsonb_agg(jsonb_build_object('currency', due.currency, 'amount_minor', due.amount_minor) order by due.currency)
      from (
        select currency, sum(amount_minor) as amount_minor
        from public.payments
        where studio_id = p_studio_id and status in ('pending', 'overdue')
        group by currency
      ) as due
    ), '[]'::jsonb),
    'accounts_payable_by_currency', coalesce((
      select jsonb_agg(jsonb_build_object('currency', due.currency, 'amount_minor', due.amount_minor) order by due.currency)
      from (
        select currency, sum(amount_minor) as amount_minor
        from public.accounts_payable
        where studio_id = p_studio_id and status = 'pending'
        group by currency
      ) as due
    ), '[]'::jsonb),
    'monthly_receivables', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'year', extract(year from bucket.month)::int,
          'month', extract(month from bucket.month)::int,
          'currency', bucket.currency,
          'amount_minor', bucket.amount_minor,
          'item_count', bucket.item_count
        ) order by bucket.month, bucket.currency
      )
      from (
        select
          date_trunc('month', due_date) as month,
          currency,
          sum(amount_minor)::bigint as amount_minor,
          count(*)::int as item_count
        from public.payments
        where studio_id = p_studio_id
          and status <> 'cancelled'
          and due_date >= date_trunc('month', current_date) - interval '3 months'
          and due_date < date_trunc('month', current_date) + interval '4 months'
        group by 1, 2
      ) as bucket
    ), '[]'::jsonb),
    'monthly_payables', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'year', extract(year from bucket.month)::int,
          'month', extract(month from bucket.month)::int,
          'currency', bucket.currency,
          'amount_minor', bucket.amount_minor,
          'item_count', bucket.item_count
        ) order by bucket.month, bucket.currency
      )
      from (
        select
          date_trunc('month', due_date) as month,
          currency,
          sum(amount_minor)::bigint as amount_minor,
          count(*)::int as item_count
        from public.accounts_payable
        where studio_id = p_studio_id
          and status <> 'cancelled'
          and due_date >= date_trunc('month', current_date) - interval '3 months'
          and due_date < date_trunc('month', current_date) + interval '4 months'
        group by 1, 2
      ) as bucket
    ), '[]'::jsonb),
    'upcoming_payments', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', priority.id,
          'contract_id', priority.contract_id,
          'title', priority.title,
          'concept', priority.concept,
          'amount_minor', priority.amount_minor,
          'currency', priority.currency,
          'due_date', priority.due_date,
          'status', priority.status
        ) order by (priority.status = 'overdue') desc, priority.due_date, priority.id
      )
      from (
        select
          payment.id,
          payment.contract_id,
          contract.title,
          payment.concept,
          payment.amount_minor,
          payment.currency,
          payment.due_date,
          case
            when payment.status = 'overdue' or payment.due_date < current_date then 'overdue'
            else 'pending'
          end as status
        from public.payments as payment
        join public.contracts as contract
          on contract.studio_id = payment.studio_id and contract.id = payment.contract_id
        where payment.studio_id = p_studio_id and payment.status in ('pending', 'overdue')
        order by
          (payment.status = 'overdue' or payment.due_date < current_date) desc,
          payment.due_date,
          payment.id
        limit 6
      ) as priority
    ), '[]'::jsonb),
    'upcoming_payables', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', priority.id,
          'payee', priority.payee,
          'concept', priority.concept,
          'amount_minor', priority.amount_minor,
          'currency', priority.currency,
          'due_date', priority.due_date,
          'status', priority.status
        ) order by (priority.status = 'overdue') desc, priority.due_date, priority.id
      )
      from (
        select
          payable.id,
          payable.payee,
          payable.concept,
          payable.amount_minor,
          payable.currency,
          payable.due_date,
          case when payable.due_date < current_date then 'overdue' else 'pending' end as status
        from public.accounts_payable as payable
        where payable.studio_id = p_studio_id and payable.status = 'pending'
        order by payable.due_date, payable.id
        limit 5
      ) as priority
    ), '[]'::jsonb),
    'recent_contracts', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', recent.id,
          'title', recent.title,
          'category', recent.contract_type,
          'status', recent.status,
          'amount_minor', recent.amount_minor,
          'collected_minor', coalesce(payments.collected_minor, 0),
          'currency', recent.currency,
          'next_payment_date', payments.next_payment_date
        ) order by recent.updated_at desc, recent.id
      )
      from (
        select id, title, contract_type, status, amount_minor, currency, updated_at
        from public.contracts
        where studio_id = p_studio_id
        order by updated_at desc, id
        limit 5
      ) as recent
      left join lateral (
        select
          sum(amount_minor) filter (where status = 'paid' and currency = recent.currency) as collected_minor,
          min(due_date) filter (where status in ('pending', 'overdue') and currency = recent.currency) as next_payment_date
        from public.payments
        where studio_id = p_studio_id and contract_id = recent.id
      ) as payments on true
    ), '[]'::jsonb),
    'next_event', (
      select jsonb_build_object(
        'name', name,
        'event_date', event_date,
        'show_time', show_time,
        'venue', venue
      )
      from public.events
      where studio_id = p_studio_id
        and event_date >= current_date
        and status not in ('draft', 'cancelled')
      order by event_date, show_time nulls last, id
      limit 1
    )
  ));
end;
$$;

revoke all on function public.get_studio_dashboard(uuid) from public, anon;
grant execute on function public.get_studio_dashboard(uuid) to authenticated;

-- Búsqueda global: artistas, obras y contratos en una sola llamada.
create or replace function public.search_studio(p_studio_id uuid, p_query text default '')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  normalized_search text := lower(trim(coalesce(p_query, '')));
begin
  if p_studio_id is null
    or not private.has_studio_role(p_studio_id, array['owner', 'admin', 'production', 'finance', 'technical', 'viewer']) then
    raise exception 'No tienes acceso a este estudio.' using errcode = '42501';
  end if;

  if length(normalized_search) < 2 then
    return jsonb_build_object('people', '[]'::jsonb, 'works', '[]'::jsonb, 'contracts', '[]'::jsonb);
  end if;

  return jsonb_build_object(
    'people', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', person.id,
          'title', person.display_name,
          'person_type', person.person_type,
          'subtitle', coalesce(nullif(person.company_name, ''), nullif(person.city, ''), nullif(person.email, ''))
        ) order by person.display_name, person.id
      )
      from (
        select id, display_name, person_type, company_name, city, email
        from public.people
        where studio_id = p_studio_id
          and (
            lower(display_name) like '%' || normalized_search || '%'
            or lower(coalesce(company_name, '')) like '%' || normalized_search || '%'
            or lower(coalesce(email, '')) like '%' || normalized_search || '%'
          )
        order by display_name, id
        limit 5
      ) as person
    ), '[]'::jsonb),
    'works', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', work.id,
          'title', work.title,
          'subtitle', coalesce(nullif(work.isrc, ''), nullif(work.iswc, ''), nullif(work.genre, ''))
        ) order by work.title, work.id
      )
      from (
        select id, title, isrc, iswc, genre
        from public.works
        where studio_id = p_studio_id
          and (
            lower(title) like '%' || normalized_search || '%'
            or lower(coalesce(alternative_title, '')) like '%' || normalized_search || '%'
            or lower(coalesce(isrc, '')) like '%' || normalized_search || '%'
            or lower(coalesce(iswc, '')) like '%' || normalized_search || '%'
          )
        order by title, id
        limit 5
      ) as work
    ), '[]'::jsonb),
    'contracts', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', contract.id,
          'title', contract.title,
          'contract_type', contract.contract_type,
          'status', contract.status,
          'subtitle', coalesce(person.display_name, contract.contract_type)
        ) order by contract.updated_at desc, contract.id
      )
      from (
        select id, title, contract_type, status, person_id, updated_at
        from public.contracts
        where studio_id = p_studio_id
          and lower(title) like '%' || normalized_search || '%'
        order by updated_at desc, id
        limit 5
      ) as contract
      left join public.people as person
        on person.studio_id = p_studio_id and person.id = contract.person_id
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.search_studio(uuid, text) from public, anon;
grant execute on function public.search_studio(uuid, text) to authenticated;
