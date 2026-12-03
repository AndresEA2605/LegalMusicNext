create or replace function public.get_studio_dashboard(p_studio_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_studio_id is null or not private.is_studio_member(p_studio_id) then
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
        limit 3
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

REVOKE ALL ON FUNCTION public.get_studio_dashboard(uuid) FROM public, anon;
grant execute on function public.get_studio_dashboard(uuid) to authenticated;
