alter table public.people
  add column if not exists address text,
  add column if not exists postal_code text,
  add column if not exists birth_date date,
  add column if not exists record_label text,
  add column if not exists discography_category text,
  add column if not exists soundexchange_id text,
  add column if not exists pro text,
  add column if not exists pro_ipi text,
  add column if not exists publisher text,
  add column if not exists publisher_ipi text,
  add column if not exists document_id text,
  add column if not exists tax_id text,
  add column if not exists legal_representative text,
  add column if not exists whatsapp_same_as_phone boolean not null default false;

update public.people
set whatsapp_same_as_phone = true, whatsapp = null
where whatsapp is not null
  and phone is not null
  and regexp_replace(whatsapp, '\D', '', 'g') <> ''
  and regexp_replace(whatsapp, '\D', '', 'g') = regexp_replace(phone, '\D', '', 'g');

alter table public.works
  add column if not exists allow_downloads boolean not null default false,
  add column if not exists audio_drive_url text;

create table if not exists public.accounts_payable (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references public.studios(id) on delete cascade,
  payee text not null check (length(trim(payee)) between 1 and 180),
  concept text not null check (length(trim(concept)) between 1 and 240),
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null default 'COP' check (currency ~ '^[A-Z]{3}$'),
  due_date date not null,
  status text not null default 'pending' check (status in ('pending', 'paid', 'cancelled')),
  paid_at timestamptz,
  notes text,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (studio_id, id)
);

create index if not exists accounts_payable_studio_due_idx
  on public.accounts_payable (studio_id, due_date, id)
  where status = 'pending';

alter table public.accounts_payable enable row level security;
revoke all on table public.accounts_payable from anon, authenticated;
grant select, insert, update, delete on public.accounts_payable to authenticated;

drop policy if exists accounts_payable_member_read on public.accounts_payable;
create policy accounts_payable_member_read on public.accounts_payable
  for select to authenticated using (
    private.has_studio_role(studio_id, array['owner', 'admin', 'production', 'finance', 'technical', 'viewer'])
  );
create policy accounts_payable_finance_insert on public.accounts_payable
  for insert to authenticated
  with check (
    private.has_studio_role(studio_id, array['owner', 'admin', 'finance'])
    and created_by = (select auth.uid())
  );
create policy accounts_payable_finance_update on public.accounts_payable
  for update to authenticated
  using (private.has_studio_role(studio_id, array['owner', 'admin', 'finance']))
  with check (private.has_studio_role(studio_id, array['owner', 'admin', 'finance']));
create policy accounts_payable_admin_delete on public.accounts_payable
  for delete to authenticated
  using (private.has_studio_role(studio_id, array['owner', 'admin']));

create trigger accounts_payable_set_updated_at
  before update on public.accounts_payable
  for each row execute function private.set_updated_at();
create trigger accounts_payable_prevent_scope_change
  before update on public.accounts_payable
  for each row execute function private.prevent_scope_change();
create trigger accounts_payable_audit
  after insert or update or delete on public.accounts_payable
  for each row execute function private.write_audit_event();

update storage.buckets
set allowed_mime_types = array[
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/jpeg',
  'image/png',
  'audio/mpeg',
  'audio/wav',
  'audio/x-wav',
  'audio/mp4',
  'audio/aac',
  'audio/ogg',
  'audio/webm',
  'audio/flac'
]
where id = 'legalmusic-private';

drop policy if exists legalmusic_files_member_read on storage.objects;
create policy legalmusic_files_member_read on storage.objects for select to authenticated
  using (
    bucket_id = 'legalmusic-private'
    and private.has_studio_role_path(
      (storage.foldername(name))[1],
      array['owner', 'admin', 'production', 'finance', 'technical', 'viewer']
    )
  );

create or replace function public.get_studio_dashboard(p_studio_id uuid)
returns jsonb
language plpgsql
stable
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

revoke all on function public.get_studio_dashboard(uuid) from public, anon;
grant execute on function public.get_studio_dashboard(uuid) to authenticated;
